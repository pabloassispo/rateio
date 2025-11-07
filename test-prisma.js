import { prisma } from '../src/config/prisma.js';

async function test() {
  try {
    const result = await prisma.\SELECT 1 as test\;
    console.log('✅ Prisma conectado:', result);
  } catch (error) {
    console.log('❌ Erro Prisma:', error);
  }
}

test();
