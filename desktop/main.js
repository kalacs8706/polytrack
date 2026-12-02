// A small Electron host for the game's static build. It serves the files over 127.0.0.1 instead
// of loading them with file://, because the game starts a worker and fetches its wasm, which a
// file:// page is not allowed to do. Everything it needs is in ./app (the build, copied there by
// prepare.cjs before packaging).
const {app,BrowserWindow,shell}=require("electron");
const http=require("http"),fs=require("fs"),path=require("path");
const ROOT=path.join(__dirname,"app");
const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".json":"application/json",".wasm":"application/wasm",".css":"text/css",".map":"application/json",".svg":"image/svg+xml",".png":"image/png",".glb":"model/gltf-binary",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".gif":"image/gif",".ico":"image/x-icon",".woff":"font/woff",".woff2":"font/woff2",".ttf":"font/ttf",".mp3":"audio/mpeg",".ogg":"audio/ogg",".wav":"audio/wav",".bin":"application/octet-stream"};
const server=http.createServer((req,res)=>{
try{
// Only the path is used, and it is resolved against the build directory: nothing outside it is
// ever served.
const url=decodeURIComponent((req.url||"/").split("?")[0].split("#")[0]);
let file=path.resolve(ROOT,"."+url);
if(file!==ROOT&&!file.startsWith(ROOT+path.sep)){res.writeHead(403,{"Content-Type":"text/plain"});return res.end("forbidden")}
if(url.endsWith("/"))file=path.join(file,"index.html");
fs.stat(file,(err,st)=>{
if(err||!st.isFile()){res.writeHead(404,{"Content-Type":"text/plain"});return res.end("not found")}
res.writeHead(200,{"Content-Type":MIME[path.extname(file).toLowerCase()]||"application/octet-stream","Cache-Control":"no-cache"});
fs.createReadStream(file).on("error",()=>res.end()).pipe(res)})}
catch(e){
// A malformed request (a broken escape, a null byte) must not take the whole app down.
try{res.writeHead(400,{"Content-Type":"text/plain"}).end("bad request")}catch(_){}}});
const listen=()=>new Promise((resolve,reject)=>{
server.once("error",reject);
server.listen(0,"127.0.0.1",()=>resolve(server.address().port))});
let win=null;
if(!app.requestSingleInstanceLock())app.quit();
else{
app.on("second-instance",(()=>{win&&(win.isMinimized()&&win.restore(),win.focus())}));
app.setAppUserModelId("com.polymod.polytrack");
app.on("window-all-closed",(()=>app.quit()));
app.whenReady().then((async()=>{
let port;
try{port=await listen()}catch(err){console.error("could not start the local server:",err);app.quit();return}
win=new BrowserWindow({width:1280,height:800,minWidth:320,minHeight:200,useContentSize:true,autoHideMenuBar:true,backgroundColor:"#28346a",icon:path.join(__dirname,"icon.png"),webPreferences:{backgroundThrottling:false,spellcheck:false}});
win.removeMenu();
// A link in the game opens in the browser instead of replacing the game.
win.webContents.setWindowOpenHandler((({url})=>{/^https:\/\//.test(url)&&setImmediate((()=>shell.openExternal(url)));return{action:"deny"}}));
win.webContents.on("before-input-event",((e,input)=>{input.type==="keyDown"&&!input.isAutoRepeat&&("F11"===input.code||(input.alt&&"Enter"===input.code))&&(win.setFullScreen(!win.isFullScreen()),e.preventDefault())}));
win.on("closed",(()=>{win=null}));
win.loadURL("http://127.0.0.1:"+port+"/")}))
}
