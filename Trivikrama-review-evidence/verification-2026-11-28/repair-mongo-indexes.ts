import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createMongoDbClient, connectMongoDb, closeMongoDb } from '../../backend/src/database/mongodb/client';
import { MONGO_COLLECTION_DEFINITIONS, readMongoBootstrapStatus } from '../../backend/src/database/mongodb/bootstrap';
const requireBackend=createRequire('D:/Trivikrama/backend/package.json');
const environment=requireBackend('dotenv').parse(readFileSync('D:/Trivikrama/backend/.env'));
async function main(){
 const client=createMongoDbClient();
 try{
  await connectMongoDb(client,{uri:environment.MONGODB_URI});
  const before=await readMongoBootstrapStatus(client);
  if(before.some((collection)=>!collection.exists||!collection.validatorConfigured||collection.mismatchedIndexes.length))throw new Error('Unexpected schema drift requires manual review.');
  const created:string[]=[];
  for(const status of before){
   const definition=MONGO_COLLECTION_DEFINITIONS.find((collection)=>collection.name===status.name)!;
   for(const name of status.missingIndexes){
    const index=definition.indexes.find((candidate)=>candidate.name===name)!;
    if(index.unique||index.expireAfterSeconds!==undefined)throw new Error('Unique or TTL index additions require separate review.');
    await client.db!.collection(status.name).createIndex(index.keys,{name:index.name,...(index.sparse === undefined ? {} : {sparse:index.sparse})});
    created.push(`${status.name}.${index.name}`);
   }
  }
  const after=await readMongoBootstrapStatus(client);
  const result={created,success:after.every((collection)=>!collection.missingIndexes.length&&!collection.mismatchedIndexes.length),collections:after};
  writeFileSync('D:/Trivikrama/Trivikrama-review-evidence/verification-2026-11-28/mongo-index-repair.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify({created:created.length,success:result.success}));
  if(!result.success)process.exitCode=1;
 }finally{await closeMongoDb(client);}
}
main().catch(()=>{console.log('Index installation failed; details withheld to protect connection configuration.');process.exitCode=1;});
