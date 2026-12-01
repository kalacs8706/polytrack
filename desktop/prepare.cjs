// Copies the game's static build into desktop/app, which is what the packaged app serves. The
// Electron entry that comes with the build is left out: desktop/main.js is the entry instead.
const fs=require("fs"),path=require("path");
const from=path.join(__dirname,"..","web"),to=path.join(__dirname,"app");
fs.rmSync(to,{recursive:true,force:true});
fs.cpSync(from,to,{recursive:true,filter:(src)=>{const rel=path.relative(from,src).split(path.sep)[0];return rel!=="electron"&&rel!=="package.json"}});
const n=fs.readdirSync(to).length;
console.log("desktop/app: copied "+n+" entries from web/");
