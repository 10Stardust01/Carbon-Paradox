"""Serve the built control plane and its stateless API for local browser tests."""
import sys
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from api.control import handler as ApiHandler
class Handler(SimpleHTTPRequestHandler):
    reply=ApiHandler.reply
    def __init__(self,*args,**kw):
        super().__init__(*args,directory=str(ROOT/'web/dist'),**kw)
    def do_GET(self):
        if self.path.split('?')[0]=='/api/control': return ApiHandler.do_GET(self)
        if self.path.split('?')[0] in ('/dashboard','/workloads','/grid','/workers','/scheduling','/decisions','/analytics'): self.path='/index.html'
        return super().do_GET()
    def do_POST(self):
        if self.path.split('?')[0]=='/api/control': return ApiHandler.do_POST(self)
        self.send_error(404)
if __name__=='__main__':
    ThreadingHTTPServer(('127.0.0.1',8765),Handler).serve_forever()
