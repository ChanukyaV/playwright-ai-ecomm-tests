const http = require("http");
const fs = require("fs");
const path = require("path");

const root = path.resolve("dashboard");
const port = Number(process.env.PORT) || 4173;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

http
  .createServer((request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);
    const relativePath =
      url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const filePath = path.resolve(root, relativePath);

    if (!filePath.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403).end("Forbidden");
      return;
    }

    fs.readFile(filePath, (error, content) => {
      if (error) {
        response
          .writeHead(error.code === "ENOENT" ? 404 : 500)
          .end(error.message);
        return;
      }
      response.writeHead(200, {
        "Content-Type":
          types[path.extname(filePath)] || "application/octet-stream",
      });
      response.end(content);
    });
  })
  .listen(port, () => {
    console.log(`Dashboard preview: http://127.0.0.1:${port}`);
  });
