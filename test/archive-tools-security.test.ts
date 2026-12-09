import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
const require=createRequire(import.meta.url);

test('patched tar and desktop asar can round-trip a packaging fixture',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'suji-archive-test-'));
  try{
    const source=path.join(directory,'source'), output=path.join(directory,'output');
    await fs.mkdir(source);await fs.mkdir(output);await fs.writeFile(path.join(source,'sample.txt'),'packaging fixture');
    const tar=require('tar');
    await tar.create({cwd:source,file:path.join(directory,'fixture.tar')},['sample.txt']);
    await tar.extract({cwd:output,file:path.join(directory,'fixture.tar')});
    assert.equal(await fs.readFile(path.join(output,'sample.txt'),'utf8'),'packaging fixture');
    // node-gyp consumes the downloaded headers archive as an input stream.
    const nodeGypRequire=createRequire(require.resolve('node-gyp/package.json'));
    const nativeTar=nodeGypRequire('tar');
    const headers=path.join(directory,'headers');await fs.mkdir(headers);
    const tarStream=createReadStream(path.join(directory,'fixture.tar'));
    const input=Readable.from((async function*(){for await(const chunk of tarStream)yield chunk;})());
    await nativeTar.extract({input,cwd:headers});
    assert.equal(await fs.readFile(path.join(headers,'sample.txt'),'utf8'),'packaging fixture');
    const asar=require('@electron/asar');
    await asar.createPackage(source,path.join(directory,'fixture.asar'));
    assert.equal(asar.extractFile(path.join(directory,'fixture.asar'),'sample.txt').toString(),'packaging fixture');
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});
