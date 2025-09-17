# PDF 布局解析器前端

这是一个简单的前端界面，用于上传 PDF 文件并通过 mineru-api 进行布局解析。

## 文件说明

- `index.html` - 主页面
- `style.css` - 样式文件
- `script.js` - JavaScript 逻辑
- `proxy_server.py` - 代理服务器（解决 CORS 问题）
- `start_frontend.sh` - 启动脚本

## 使用方法

### 方法1：直接启动
```bash
cd mineru
python3 proxy_server.py
```

### 方法2：使用启动脚本
```bash
cd mineru
./start_frontend.sh
```

### 方法3：SSH 端口转发（推荐）
在本地机器上运行：
```bash
ssh -L 8000:localhost:8000 -L 8080:localhost:8080 username@your-server-ip
```

然后在本地浏览器访问：
```
http://localhost:8080/index.html
```

## 功能

- ✅ 上传 PDF 文件
- ✅ 调用 mineru-api 进行解析
- ✅ 以图片形式逐页显示解析结果
- ✅ 响应式图片画廊布局
- ✅ 计时功能
- ✅ 错误处理
- ✅ CORS 支持

## 注意事项

- 确保 mineru-api 服务正在运行在端口 8000
- 前端代理服务器运行在端口 8080
- 支持大文件上传和响应处理
