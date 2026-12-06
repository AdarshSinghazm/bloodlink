import mongoose from 'mongoose';
import './models/index.js';

let memoryServer = null;

export async function connectDb(uri) {
  if (!uri) {
    // Dev/test only: spins up a throwaway MongoDB. devDependency, so not present in production installs.
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
    console.log('[db] using in-memory MongoDB (data is lost on restart)');
  }
  await mongoose.connect(uri);
  // $geoNear needs the 2dsphere index to exist before the first query.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function disconnectDb() {
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  memoryServer = null;
}
