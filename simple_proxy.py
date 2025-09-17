#!/usr/bin/env python3
import http.server
import socketserver
import requests
import json
from urllib.parse import urlparse, parse_qs

class SimpleProxyHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_POST(self):
        if self.path == '/api/file_parse':
            try:
                print(f"收到请求: {self.path}")
                
                # 读取请求数据
                content_length = int(self.headers['Content-Length'])
                post_data = self.rfile.read(content_length)
                
                print(f"请求数据大小: {len(post_data)} bytes")
                
                # 使用 requests 转发请求
                response = requests.post(
                    'http://localhost:8000/file_parse',
                    data=post_data,
                    headers={'Content-Type': self.headers['Content-Type']},
                    timeout=60
                )
                
                print(f"API 响应状态: {response.status_code}")
                print(f"API 响应大小: {len(response.content)} bytes")
                
                # 返回响应
                self.send_response(response.status_code)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(response.content)))
                self.end_headers()
                self.wfile.write(response.content)
                
                print("响应发送完成")
                
            except requests.exceptions.RequestException as e:
                print(f"请求错误: {e}")
                self.send_response(500)
                self.send_header('Content-Type', 'text/plain')
                self.end_headers()
                error_msg = f'请求错误: {str(e)}'
                self.wfile.write(error_msg.encode())
                
            except Exception as e:
                print(f"未知错误: {e}")
                self.send_response(500)
                self.send_header('Content-Type', 'text/plain')
                self.end_headers()
                error_msg = f'服务器错误: {str(e)}'
                self.wfile.write(error_msg.encode())
        else:
            super().do_POST()

if __name__ == "__main__":
    PORT = 8080
    Handler = SimpleProxyHandler
    
    with socketserver.TCPServer(("", PORT), Handler) as httpd:
        print(f"简单代理服务器运行在端口 {PORT}")
        print(f"访问: http://localhost:{PORT}")
        httpd.serve_forever()
