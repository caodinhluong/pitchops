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
    .setTitle('PitchOps Tournament Engine API')
    .setDescription(
      'Berger Round-Robin + Constraint Pitch Scheduler + FIFA Head-to-Head Standings + Realtime Socket.IO Match Center',
    )
    .setVersion('1.0.0')
    .build();
  const doc = SwaggerModule.createDocument(app, swaggerCfg);
  SwaggerModule.setup('docs', app, doc);

  const port = Number(process.env.API_PORT || 4001);
  await app.listen(port);
  console.log(`[pitchops-api] NestJS listening on http://localhost:${port} (Swagger: /docs)`);

  const shutdown = async () => {
    await redisAdapter.closeRedis();
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[pitchops-api] Fatal startup error:', err);
  process.exit(1);
});
