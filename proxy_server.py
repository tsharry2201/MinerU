#!/usr/bin/env python3
import http.server
import socketserver
import urllib.request
import urllib.parse
import json
from urllib.error import HTTPError, URLError

class CORSProxyHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        super().end_headers()
    
    def do_GET(self):
        # 处理静态文件请求
        if self.path.startswith('/output/') or self.path.startswith('/result/'):
            # 直接提供静态文件服务
            super().do_GET()
        else:
            # 其他GET请求也提供静态文件服务
            super().do_GET()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_POST(self):
        print(f"收到POST请求: {self.path}")
        if self.path == '/api/file_parse':
            try:
                # 读取请求数据
                content_length = int(self.headers['Content-Length'])
                post_data = self.rfile.read(content_length)
                
                # 转发到 mineru-api
                url = 'http://localhost:8000/file_parse'
                req = urllib.request.Request(url, data=post_data)
                
                # 复制请求头
                for header, value in self.headers.items():
                    if header.lower() not in ['host', 'content-length']:
                        req.add_header(header, value)
                
                # 发送请求
                with urllib.request.urlopen(req) as response:
                    # 读取完整响应
                    response_data = response.read()
                    
                    # 原样返回响应状态码
                    self.send_response(response.status)
                    
                    # 原样复制所有响应头
                    for header, value in response.headers.items():
                        if header.lower() not in ['connection', 'transfer-encoding']:
                            self.send_header(header, value)
                    
                    self.end_headers()
                    try:
                        self.wfile.write(response_data)
                        self.wfile.flush()
                    except BrokenPipeError:
                        # 客户端断开连接，忽略错误
                        pass
                    
            except HTTPError as e:
                self.send_response(e.code)
                self.end_headers()
                try:
                    self.wfile.write(f'HTTP Error {e.code}: {e.reason}'.encode())
                except BrokenPipeError:
                    pass
            except URLError as e:
                self.send_response(500)
                self.end_headers()
                try:
                    self.wfile.write(f'URL Error: {e.reason}'.encode())
                except BrokenPipeError:
                    pass
            except Exception as e:
                self.send_response(500)
                self.end_headers()
                try:
                    self.wfile.write(f'Error: {str(e)}'.encode())
                except BrokenPipeError:
                    pass
        else:
            super().do_POST()

if __name__ == "__main__":
    PORT = 8081
    Handler = CORSProxyHandler
    
    with socketserver.TCPServer(("", PORT), Handler) as httpd:
        print(f"代理服务器运行在端口 {PORT}")
        print(f"访问: http://localhost:{PORT}")
        httpd.serve_forever()
