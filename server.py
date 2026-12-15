import http.server
import os
import socketserver
import sys

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class GameHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.html': 'text/html; charset=utf-8',
        '.htm': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.ico': 'image/x-icon',
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
        super().end_headers()

    def do_GET(self):
        if self.path == '/' or self.path == '':
            self.path = '/index.html'
        return super().do_GET()


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


def main():
    port = DEFAULT_PORT
    while port < DEFAULT_PORT + 20:
        try:
            with ReusableTCPServer(('127.0.0.1', port), GameHTTPRequestHandler) as httpd:
                print(f'WildLens 3D server running at http://127.0.0.1:{port}/index.html', flush=True)
                httpd.serve_forever()
            break
        except OSError:
            port += 1


if __name__ == '__main__':
    main()
