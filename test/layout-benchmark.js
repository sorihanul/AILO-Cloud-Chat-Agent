const compare = require('../cloud-agent-portable').compareLayouts
for(const [tasks,projects] of [[20,1],[100000,1],[100000,250]]){
  const keys=['profile','p.p','p.p.c.session']
  for(let i=1;i<projects;i++)keys.push('p.q'+i)
  for(let i=0;i<tasks;i++)keys.push('p.'+(i%projects?'q'+i%projects:'p')+'.t.'+i)
  for(const ticket of [false,true]){
    const work=[{project:'p',task:'0',thread:'session',ticket}]
    console.log(JSON.stringify({tasks,projects,ticket,...compare(keys,work)}))
  }
}
