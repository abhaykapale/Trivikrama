const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = 'D:/Trivikrama';
const evidence = root+'/Trivikrama-review-evidence/verification-2026-11-28';
const results = [];
function run(name, directory, program, args) {
 const windowsNpm=program==='npm.cmd';
 const command=windowsNpm?'cmd.exe':program;
 const commandArgs=windowsNpm?['/d','/s','/c','npm.cmd '+args.join(' ')]:args;
 const result=spawnSync(command,commandArgs,{cwd:root+'/'+directory,encoding:'utf8',timeout:240000,windowsHide:true});
 fs.writeFileSync(path.join(evidence,name+'.log'),(result.stdout||'')+(result.stderr||''));
 const entry={name,directory,command:program+' '+args.join(' '),exitCode:result.status,signal:result.signal};
 results.push(entry);console.log(name+': exit '+result.status);
 if(result.status!==0)console.log(((result.stdout||'')+(result.stderr||'')).split('\n').slice(-30).join('\n'));
 fs.writeFileSync(path.join(evidence,'check-results.json'),JSON.stringify(results,null,2));
}
for(const check of ['lint','typecheck'])run('frontend-'+check,'frontend','npm.cmd',['run',check]);
run('frontend-tests','frontend','npm.cmd',['test']);
run('frontend-build','frontend','npm.cmd',['run','build']);
for(const check of ['typecheck','build','typecheck:be01a-tests'])run('backend-'+check.replaceAll(':','-'),'backend','npm.cmd',['run',check]);
function files(directory){return fs.readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(path.join(directory,entry.name)):/\.test\.(ts|cjs)$/.test(entry.name)?[path.join(directory,entry.name)]:[]);}
run('backend-unit-final','backend',process.execPath,['--import','tsx','--test','--test-concurrency=4',...files(root+'/backend/tests/unit')]);
run('backend-build-contract','backend','npm.cmd',['run','verify:build-contract']);
run('contracts','contracts/collector-ingress/v1','npm.cmd',['test']);
const python=root+'/ai-engine/.venv/Scripts/python.exe';
run('ai-pytest-final','ai-engine',python,['-m','pytest','-o','cache_dir='+evidence+'/pytest-cache']);
run('ai-ruff-format','ai-engine',python,['-m','ruff','format','--check','.']);
run('ai-ruff-check','ai-engine',python,['-m','ruff','check','.']);
run('ai-mypy','ai-engine',python,['-m','mypy','app','scripts']);
run('ai-dependencies','ai-engine',python,['-m','pip','check']);
process.exitCode=results.every(result=>result.exitCode===0)?0:1;
