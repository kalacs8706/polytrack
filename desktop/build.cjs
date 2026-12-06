// One command for a desktop build: stage web/ into desktop/app, then wrap it with Electron for
// this machine. The output is release/PolyTrack-<platform>-x64. Pass win32 or linux to build for
// the other one; everything is already pinned, so no other setup is needed.
const {execFileSync}=require("child_process"),path=require("path"),os=require("os");
const root=path.join(__dirname,"..");
const platform=process.argv[2]||(os.platform()==="win32"?"win32":"linux");
// Same Electron the release workflow uses, read from the wrapper's own package.json.
const electronVersion=require("./package.json").devDependencies.electron;
const run=(file,args)=>{console.log("> "+file+" "+args.join(" "));execFileSync(file,args,{cwd:root,stdio:"inherit",shell:process.platform==="win32"})};
run(process.execPath,[path.join(__dirname,"prepare.cjs"),platform]);
run(process.platform==="win32"?"npx.cmd":"npx",[
"--yes","@electron/packager","desktop","PolyTrack",
"--platform="+platform,
"--arch=x64",
"--electron-version="+electronVersion,
"--icon="+path.join("desktop","win32"===platform?"icon.ico":"icon.png"),
"--out=release",
"--overwrite",
"--asar"]);
console.log("\nbuilt release/PolyTrack-"+platform+"-x64");
