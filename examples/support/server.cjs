const http = require("node:http");
const answer = require("./support.cjs");

function chatbot(req,res) {
  res.setHeader("Content-Type","application/json");
  if (req.method !== "POST" || !["/chat","/changed"].includes(req.url)) {
    res.writeHead(404).end("{}");
    return;
  }
  let body = "";
  req.setEncoding("utf8");
  req.on("data",chunk=>{
    body+=chunk;
    if (body.length>65536) req.destroy();
  });
  req.on("end",()=>{
    try {
      const {message}=JSON.parse(body);
      if (typeof message !== "string") throw Error();
      const reply = req.url==="/changed" && message==="Return period?" ? "60 days" : answer(message);
      res.end(JSON.stringify({data:{answer:reply}}));
    } catch {
      res.writeHead(400).end("{}");
    }
  });
}

module.exports = chatbot;
if (require.main===module) {
  http.createServer(chatbot).listen(4317,"127.0.0.1",()=>console.log("Demo chatbot listening on 127.0.0.1:4317"));
}
