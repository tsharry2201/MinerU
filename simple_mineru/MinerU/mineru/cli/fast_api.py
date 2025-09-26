import uuid
import os
import re
import tempfile
import asyncio
import uvicorn
import click
import zipfile
import hashlib
import json
import time
import requests
from pathlib import Path
import glob
from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, FileResponse
from typing import List, Optional
from loguru import logger
from base64 import b64encode

from mineru.cli.common import aio_do_parse, read_fn, pdf_suffixes, image_suffixes
from mineru.utils.cli_parser import arg_parse
from mineru.version import __version__

app = FastAPI()
app.add_middleware(GZipMiddleware, minimum_size=1000)


def sanitize_filename(filename: str) -> str:
    """
    格式化压缩文件的文件名
    移除路径遍历字符, 保留 Unicode 字母、数字、._- 
    禁止隐藏文件
    """
    sanitized = re.sub(r'[/\\\.]{2,}|[/\\]', '', filename)
    sanitized = re.sub(r'[^\w.-]', '_', sanitized, flags=re.UNICODE)
    if sanitized.startswith('.'):
        sanitized = '_' + sanitized[1:]
    return sanitized or 'unnamed'

def cleanup_file(file_path: str) -> None:
    """清理临时 zip 文件"""
    try:
        if os.path.exists(file_path):
            os.remove(file_path)
    except Exception as e:
        logger.warning(f"fail clean file {file_path}: {e}")

def encode_image(image_path: str) -> str:
    """Encode image using base64"""
    with open(image_path, "rb") as f:
        return b64encode(f.read()).decode()


def get_infer_result(file_suffix_identifier: str, pdf_name: str, parse_dir: str) -> Optional[dict]:
    """从结果文件中读取推理结果"""
    result_file_path = os.path.join(parse_dir, f"{pdf_name}{file_suffix_identifier}")
    if os.path.exists(result_file_path):
        print("reading!")
        with open(result_file_path, "r", encoding="utf-8") as fp:
            return json.load(fp)
    print("not reading!")
    return None


@app.post(path="/file_parse",)
async def parse_pdf(
        files: List[UploadFile] = File(...),
        output_dir: str = Form("./result"),
        lang_list: List[str] = Form(["ch"]),
        backend: str = Form("pipeline"),
        parse_method: str = Form("auto"),
        formula_enable: bool = Form(False),
        table_enable: bool = Form(False),
        ocr_enable: bool = Form(False),
        server_url: Optional[str] = Form(None),
        return_md: bool = Form(False),
        return_layout: bool = Form(True),
        return_middle_json: bool = Form(False),
        return_model_output: bool = Form(False),
        return_content_list: bool = Form(True),
        return_images: bool = Form(False),
        response_format_zip: bool = Form(False),
        start_page_id: int = Form(0),
        end_page_id: int = Form(99999),
):

    # 获取命令行配置参数
    config = getattr(app.state, "config", {})

    try:

        # 处理上传的PDF文件
        pdf_file_names = []
        pdf_bytes_list = []
        file_contents = []  # 保存文件内容用于后台任务
        file_names = []
        file_content_types = []

        for file in files:
            content = await file.read()
            pdf_file_names.append(file.filename)
            
            # 保存文件内容用于后台任务
            file_contents.append(content)
            file_names.append(file.filename)
            file_content_types.append(file.content_type)
            
            # 创建唯一的输出目录
            unique_id = hashlib.sha256(content).hexdigest()
            unique_dir = os.path.join(output_dir, unique_id)
            if not os.path.exists(unique_dir):
                os.makedirs(unique_dir)
                file_path = Path(file.filename)

                # 如果是图像文件或PDF，使用read_fn处理
                if file_path.suffix.lower() in pdf_suffixes + image_suffixes:
                    # 创建临时文件以便使用read_fn
                    temp_path = Path(unique_dir) / file_path.name
                    with open(temp_path, "wb") as f:
                        f.write(content)

                    try:
                        pdf_bytes = read_fn(temp_path)
                        pdf_bytes_list.append(pdf_bytes)
                        pdf_file_names.append(file_path.stem)
                        os.remove(temp_path)  # 删除临时文件
                    except Exception as e:
                        return JSONResponse(
                            status_code=400,
                            content={"error": f"Failed to load file: {str(e)}"}
                        )
                else:
                    return JSONResponse(
                        status_code=400,
                        content={"error": f"Unsupported file type: {file_path.suffix}"}
                    )


        # 设置语言列表，确保与文件数量一致
        actual_lang_list = lang_list
        if len(actual_lang_list) != len(pdf_file_names):
            # 如果语言列表长度不匹配，使用第一个语言或默认"ch"
            actual_lang_list = [actual_lang_list[0] if actual_lang_list else "ch"] * len(pdf_file_names)

        # 调用异步处理函数（快速版本）
        await aio_do_parse(
            output_dir=unique_dir,
            pdf_file_names=pdf_file_names,
            pdf_bytes_list=pdf_bytes_list,
            p_lang_list=actual_lang_list,
            backend=backend,
            parse_method=parse_method,
            formula_enable=False,
            table_enable=False,
            ocr_enable=False,
            server_url=server_url,
            f_draw_layout_bbox=return_layout,
            f_draw_span_bbox=False,
            f_dump_md=return_md,
            f_dump_middle_json=return_middle_json,
            f_dump_model_output=return_model_output,
            f_dump_orig_pdf=False,
            f_dump_content_list=return_content_list,
            start_page_id=start_page_id,
            end_page_id=end_page_id,
            **config
        )

        # 根据 response_format_zip 决定返回类型
        if response_format_zip:
            zip_fd, zip_path = tempfile.mkstemp(suffix=".zip", prefix="mineru_results_")
            os.close(zip_fd) 
            with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
                for pdf_name in pdf_file_names:
                    safe_pdf_name = sanitize_filename(pdf_name)
                    if backend.startswith("pipeline"):
                        parse_dir = os.path.join(unique_dir, pdf_name, parse_method)
                    else:
                        parse_dir = os.path.join(unique_dir, pdf_name, "vlm")

                    if not os.path.exists(parse_dir):
                        continue

                    # 写入文本类结果
                    if return_md:
                        path = os.path.join(parse_dir, f"{pdf_name}.md")
                        if os.path.exists(path):
                            zf.write(path, arcname=os.path.join(safe_pdf_name, f"{safe_pdf_name}.md"))

                    if return_middle_json:
                        path = os.path.join(parse_dir, f"{pdf_name}_middle.json")
                        if os.path.exists(path):
                            zf.write(path, arcname=os.path.join(safe_pdf_name, f"{safe_pdf_name}_middle.json"))

                    if return_model_output:
                        if backend.startswith("pipeline"):
                            path = os.path.join(parse_dir, f"{pdf_name}_model.json")
                        else:
                            path = os.path.join(parse_dir, f"{pdf_name}_model_output.txt")
                        if os.path.exists(path): 
                            zf.write(path, arcname=os.path.join(safe_pdf_name, os.path.basename(path)))

                    if return_content_list:
                        path = os.path.join(parse_dir, f"{pdf_name}_content_list.json")
                        if os.path.exists(path):
                            zf.write(path, arcname=os.path.join(safe_pdf_name, f"{safe_pdf_name}_content_list.json"))

                    # 写入图片
                    if return_images:
                        images_dir = os.path.join(parse_dir, "images")
                        image_paths = glob.glob(os.path.join(glob.escape(images_dir), "*.jpg"))
                        for image_path in image_paths:
                            zf.write(image_path, arcname=os.path.join(safe_pdf_name, "images", os.path.basename(image_path)))

            return FileResponse(
                path=zip_path,
                media_type="application/zip",
                filename="results.zip",
                background=BackgroundTask(cleanup_file, zip_path)
            )
        else:
            # 构建 JSON 结果
            pdf_name = pdf_file_names[0]

            url = "http://124.222.201.87:8080/api/v1"
            new_kdf_url = f"{url}/kdfs"
            new_kdf_response = requests.post(new_kdf_url, json={
                "name": pdf_name,
                "url": unique_id,
                "user_id": 0,
            })
            if new_kdf_response.status_code != 200 and new_kdf_response.status_code != 201:
                raise Exception(f"Failed to create kdf: {new_kdf_response.json()}")
            print("create kdf success")
            kdf_id = new_kdf_response.json()['data']['id']
            
            # 准备文件上传数据
            file_content = file_contents[0]
            file_name = file_names[0]
            file_content_type = file_content_types[0]
            
            oss_upload_url = f"{url}/file-upload/from-form"
            oss_upload_response = requests.post(oss_upload_url, 
                files={'file': (file_name, file_content, file_content_type)},
                data={
                    'user_id': '0',
                    'path': unique_id,
                    'bucket': 'pdfs'
                })
            if oss_upload_response.status_code != 200 and oss_upload_response.status_code != 201:
                raise Exception(f"Failed to upload file to oss: {oss_upload_response.json()}")
            print("upload file to oss success")

            if backend.startswith("pipeline"):
                parse_dir = os.path.join(unique_dir, pdf_name, parse_method)
            else:
                parse_dir = os.path.join(unique_dir, pdf_name, "vlm")
            result = get_infer_result("_content_list.json", pdf_name, parse_dir)
            ret = {}
            last_id = {}
            new_bbox_url = f"{url}/bboxes"
            bbox_ids = {}
            for res in result:
                page_idx = res['page_idx'] + 1
                if page_idx not in ret:
                    ret[page_idx] = []
                    last_id[page_idx] = 0
                dt = {}
                dt['id'] = f"{res['type']}_{page_idx}_{last_id[page_idx]}"
                new_bbox = {
                    'name': f"{res['type']}_{page_idx}_{last_id[page_idx]}",
                    'type': res['type'],
                    'xmin': res['bbox'][0],
                    'ymin': res['bbox'][1],
                    'xmax': res['bbox'][2],
                    'ymax': res['bbox'][3],
                    'page_id': page_idx,
                    'kdf_id': kdf_id,
                }
                last_id[page_idx] += 1
                dt['type'] = res['type']
                dt['bbox'] = res['bbox']
                dt['page'] = page_idx
                
                new_bbox_response = requests.post(new_bbox_url, json=new_bbox)
                if new_bbox_response.status_code != 200 and new_bbox_response.status_code != 201:
                    raise Exception(f"Failed to create bbox: {new_bbox_response.json()}")
                
                response_data = new_bbox_response.json()['data']
                bbox_ids[response_data['name']] = response_data['id']
                dt['bboxid'] = response_data['id']
                ret[page_idx].append(dt)
            
            print("create bbox success")
            
            # 使用线程池执行后台任务，确保不阻塞响应
            import concurrent.futures
            import threading
            
            def run_background_task():
                import asyncio
                # 在新的事件循环中运行后台任务
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                try:
                    loop.run_until_complete(
                        handle_database(
                            kdf_id=kdf_id,
                            bbox_ids=bbox_ids,
                            output_dir=unique_dir,
                            pdf_file_names=pdf_file_names,
                            pdf_bytes_list=pdf_bytes_list,
                            p_lang_list=actual_lang_list,
                            backend=backend,
                            parse_method=parse_method,
                            formula_enable=True,
                            table_enable=True,
                            ocr_enable=True,
                            server_url=server_url,
                            f_draw_layout_bbox=return_layout,
                            f_draw_span_bbox=False,
                            f_dump_md=return_md,
                            f_dump_middle_json=return_middle_json,
                            f_dump_model_output=return_model_output,
                            f_dump_orig_pdf=False,
                            f_dump_content_list=return_content_list,
                            start_page_id=start_page_id,
                            end_page_id=end_page_id,
                            **config
                        )
                    )
                finally:
                    loop.close()
            
            # 创建守护线程执行后台任务，不等待完成
            background_thread = threading.Thread(target=run_background_task, daemon=True)
            background_thread.start()

            return JSONResponse(
                status_code=200,
                content= {
                    "jobId" : str(kdf_id),
                    "blocksByPage" : ret
                }
            )
    except Exception as e:
        logger.exception(e)
        return JSONResponse(
            status_code=500,
            content={"error": f"Failed to process file: {str(e)}"}
        )

async def handle_database(
        kdf_id: str,
        bbox_ids: dict,
        output_dir: str,
        pdf_file_names: List[str],
        pdf_bytes_list: List[bytes],
        p_lang_list: List[str],
        backend: str,
        parse_method: str,
        formula_enable: bool,
        table_enable: bool,
        ocr_enable: bool,
        server_url: Optional[str],
        f_draw_layout_bbox: bool,
        f_draw_span_bbox: bool,
        f_dump_md: bool,
        f_dump_middle_json: bool,
        f_dump_model_output: bool,
        f_dump_orig_pdf: bool,
        f_dump_content_list: bool,
        start_page_id: int,
        end_page_id: int,
        **config):

    await aio_do_parse(
        output_dir=output_dir,
        pdf_file_names=pdf_file_names,
        pdf_bytes_list=pdf_bytes_list,
        p_lang_list=p_lang_list,
        backend=backend,
        parse_method=parse_method,
        formula_enable=formula_enable,
        table_enable=table_enable,
        ocr_enable=ocr_enable,
        server_url=server_url,
        f_draw_layout_bbox=f_draw_layout_bbox,
        f_draw_span_bbox=f_draw_span_bbox,
        f_dump_md=f_dump_md,
        f_dump_middle_json=f_dump_middle_json,
        f_dump_model_output=f_dump_model_output,
        f_dump_orig_pdf=f_dump_orig_pdf,
        f_dump_content_list=f_dump_content_list,
        start_page_id=start_page_id,
        end_page_id=end_page_id,
        **config
    )
    url = "http://124.222.201.87:8080/api/v1"
    pdf_name = pdf_file_names[0]

    if backend.startswith("pipeline"):
        parse_dir = os.path.join(output_dir, pdf_name, parse_method)
    else:
        parse_dir = os.path.join(output_dir, pdf_name, "vlm")
    result = get_infer_result("_content_list.json", pdf_name, parse_dir)
    last_id = {}
    for res in result:
        page_idx = res['page_idx'] + 1
        if page_idx not in last_id:
            last_id[page_idx] = 0
        new_bbox = {
            'name': f"{res['type']}_{page_idx}_{last_id[page_idx]}",
            'type': res['type'],
            'content': res['text'] if 'text' in res else None,
            'xmin': res['bbox'][0],
            'ymin': res['bbox'][1],
            'xmax': res['bbox'][2],
            'ymax': res['bbox'][3],
            'page_id': page_idx,
            'kdf_id': kdf_id,
        }
        last_id[page_idx] += 1
        if new_bbox['name'] in bbox_ids:
            new_bbox_url = f"{url}/bboxes/{bbox_ids[new_bbox['name']]}"
            new_bbox_response = requests.put(new_bbox_url, json=new_bbox)
            if new_bbox_response.status_code != 200 and new_bbox_response.status_code != 201:
                raise Exception(f"Failed to update bbox: {new_bbox_response.text}")
        else:
            new_bbox_url = f"{url}/bboxes"
            new_bbox_response = requests.post(new_bbox_url, json=new_bbox)
            if new_bbox_response.status_code != 200 and new_bbox_response.status_code != 201:
                raise Exception(f"Failed to update bbox: {new_bbox_response.text}")
    
    print("update bbox success")
    return

    

@click.command(context_settings=dict(ignore_unknown_options=True, allow_extra_args=True))
@click.pass_context
@click.option('--host', default='127.0.0.1', help='Server host (default: 127.0.0.1)')
@click.option('--port', default=8000, type=int, help='Server port (default: 8000)')
@click.option('--reload', is_flag=True, help='Enable auto-reload (development mode)')
def main(ctx, host, port, reload, **kwargs):

    kwargs.update(arg_parse(ctx))

    # 将配置参数存储到应用状态中
    app.state.config = kwargs

    """启动MinerU FastAPI服务器的命令行入口"""
    print(f"Start MinerU FastAPI Service: http://{host}:{port}")
    print("The API documentation can be accessed at the following address:")
    print(f"- Swagger UI: http://{host}:{port}/docs")
    print(f"- ReDoc: http://{host}:{port}/redoc")

    uvicorn.run(
        "mineru.cli.fast_api:app",
        host=host,
        port=port,
        reload=reload
    )


if __name__ == "__main__":
    main()