import {setTimeout as wait} from 'node:timers/promises';
import {pipelineJobSchema} from '@dorpon/shared';
const secret=process.env.API_SECRET;
const endpoint='http://127.0.0.1:'+ (process.env.PORT??'4000')+'/api/v1/pipeline';
async function request(path,method='GET'){
 const response=await fetch(endpoint+path,{method,headers:{'x-api-secret':secret},signal:AbortSignal.timeout(12000),redirect:'error'});
 const data=await response.json();
 if(!response.ok)throw new Error(data.error?.message??'Pipeline request failed (HTTP '+response.status+').');
 return data;
}
try{
 console.info('Starting a background news run.');
 let job=pipelineJobSchema.parse(await request('/jobs','POST'));
 let stage='';
 while(true){
  if(stage!==job.stage){stage=job.stage;console.info(stage,job.processed+'/'+job.total,'processed,',job.saved,'saved');}
  if(['completed','failed','timed-out'].includes(job.stage))break;
  await wait(2500);
  job=pipelineJobSchema.parse(await request('/jobs/'+job.id));
 }
 if(job.stage==='completed'){console.info(JSON.stringify(job.result,null,2));console.info('Open http://localhost:3000 to read the news.');}
 else{console.error(job.message);process.exitCode=1;}
}catch(error){
 console.error(error instanceof Error?error.message:'Could not run the pipeline.');
 console.error('Check that pnpm dev is running and API_SECRET matches apps/server/.env.');
 process.exitCode=1;
}