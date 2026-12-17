from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from functools import partial
import webbrowser
root=Path(__file__).resolve().parents[1]/'build'/'web'
if not (root/'index.html').exists():
    raise SystemExit('Run platform/web/build.ps1 to build the web game first.')
url='http://127.0.0.1:8731/'
try:
    server=ThreadingHTTPServer(('127.0.0.1',8731),partial(SimpleHTTPRequestHandler,directory=str(root)))
except OSError:
    import urllib.request
    if urllib.request.urlopen(url,timeout=2).read()!=(root/'index.html').read_bytes():
        raise
    webbrowser.open(url)
else:
    print(url,' - Ctrl+C to stop')
    webbrowser.open(url)
    server.serve_forever()
