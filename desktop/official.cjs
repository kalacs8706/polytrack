// PolyTrack's public leaderboard lives on its own API, which answers only its official game
// page: a request from any other origin is refused with 403. The packaged app serves the game
// from 127.0.0.1, so the page cannot read that board itself. It asks its own origin instead
// (/pt-official/...), and this module forwards the request from Node, which is not a browser
// origin, naming the official page in the headers the API checks.
const https=require("https");
const PREFIX="/pt-official";
const HOST="vps.kodub.com",OFFICIAL="https://app-polytrack.kodub.com";
const TIMEOUT=15000;
function handle(req,res){
// Only the API's own paths are forwarded, so this route cannot be used to reach anything else.
const rest=(req.url||"").slice(PREFIX.length);
if(!/^\/v6\//.test(rest)){res.writeHead(403,{"Content-Type":"text/plain"});res.end("forbidden");return}
const headers={"Accept":"application/json","Origin":OFFICIAL,"Referer":OFFICIAL+"/","User-Agent":"PolyMod-desktop"};
for(const k of ["content-type","content-length","accept-language"])if(req.headers[k])headers[k]=req.headers[k];
const up=https.request({host:HOST,path:rest,method:req.method||"GET",headers:headers},(r)=>{
res.writeHead(r.statusCode||502,{"Content-Type":r.headers["content-type"]||"application/json","Cache-Control":"no-store"});
r.pipe(res)});
up.setTimeout(TIMEOUT,()=>up.destroy(new Error("official api timeout")));
up.on("error",()=>{try{
if(!res.headersSent)res.writeHead(502,{"Content-Type":"application/json","Cache-Control":"no-store"});
res.end('{"error":"official api unreachable"}')}catch(e){}});
req.pipe(up);
}
module.exports={handle,PREFIX};
