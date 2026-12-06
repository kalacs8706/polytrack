// One command for the APK: stage web/ into www/, install Capacitor when it is missing, create the
// Android project on the first run, apply configure.cjs, then let Gradle build the debug APK.
// Needs a JDK (21) and the Android SDK; the release workflow runs exactly these steps.
const {execFileSync}=require("child_process"),fs=require("fs"),path=require("path");
const root=path.join(__dirname,".."),here=__dirname;
const npx=process.platform==="win32"?"npx.cmd":"npx";
const run=(file,args,cwd)=>{console.log("> "+file+" "+args.join(" "));execFileSync(file,args,{cwd:cwd||here,stdio:"inherit",shell:process.platform==="win32"})};
run(process.execPath,[path.join(here,"prepare.cjs"),"android"]);
if(!fs.existsSync(path.join(here,"node_modules","@capacitor","cli")))run("npm",["ci","--no-audit","--no-fund"]);
if(!fs.existsSync(path.join(here,"android")))run(npx,["cap","add","android"]);
run(process.execPath,[path.join(here,"configure.cjs")]);
run(npx,["cap","sync","android"]);
if(process.platform!=="win32")execFileSync("chmod",["+x",path.join(here,"android","gradlew")]);
run(process.platform==="win32"?path.join(here,"android","gradlew.bat"):"./gradlew",["assembleDebug","--no-daemon"],path.join(here,"android"));
const apk=path.join(here,"android","app","build","outputs","apk","debug","app-debug.apk");
fs.copyFileSync(apk,path.join(root,"PolyTrack-android.apk"));
console.log("\nbuilt PolyTrack-android.apk");
