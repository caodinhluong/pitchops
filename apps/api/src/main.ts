import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { RedisIoAdapter } from './realtime/redis-io.adapter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: '*' });

  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6381';
  const redisAdapter = new RedisIoAdapter(app, redisUrl);
  try {
    await redisAdapter.connectToRedis();
    app.useWebSocketAdapter(redisAdapter);
    console.log(`[pitchops-api] Socket.IO Redis Pub/Sub adapter connected (${redisUrl})`);
  } catch (err) {
    console.warn('[pitchops-api] Redis unavailable, falling back to in-memory Socket.IO adapter:', err);
  }

  const swaggerCfg = new DocumentBuilder()
    .setTitle('PitchOps Tournament Operations Engine API')
    .setDescription(
      'Berger Round-Robin (Single/Double Legs) + Conflict-Checked Pitch Scheduler + FIFA Recursive H2H Standings + Event-Sourced Match Ledger (Undo & Penalties) + Socket.IO Redis Pub/Sub',
    )
    .setVersion('2.0.0')
    .addBearerAuth()
    .build();
  const doc = SwaggerModule.createDocument(app, swaggerCfg);
  SwaggerModule.setup('docs', app, doc);

  const port = Number(process.env.API_PORT || 4001);
  await app.listen(port);
  console.log(`[pitchops-api] NestJS v2.0 listening on http://localhost:${port} (Swagger: /docs)`);

  const shutdown = async () => {
    await app.close();
    await redisAdapter.closeRedis();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[pitchops-api] Fatal startup error:', err);
  process.exit(1);
});
