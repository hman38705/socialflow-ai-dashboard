import { swaggerSpec } from '../swagger';

describe('swaggerSpec', () => {
  it('builds a valid OpenAPI 3.0 document', () => {
    const spec = swaggerSpec as Record<string, unknown>;
    expect(spec.openapi).toBe('3.0.3');
    expect((spec.info as Record<string, unknown>).title).toBe('SocialFlow AI Dashboard API');
  });

  it('registers the bearerAuth security scheme', () => {
    const spec = swaggerSpec as any;
    expect(spec.components.securitySchemes.bearerAuth.type).toBe('http');
    expect(spec.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
  });

  it('defines shared schemas used across routes', () => {
    const spec = swaggerSpec as any;
    for (const name of ['Error', 'AuthTokens', 'Post', 'Organization']) {
      expect(spec.components.schemas).toHaveProperty(name);
    }
  });

  it('documents validation constraints and 400 responses on admin routes (#1975)', () => {
    const spec = swaggerSpec as any;

    const retry = spec.paths['/admin/jobs/retry'].post;
    expect(retry.requestBody.content['application/json'].schema.properties.limit).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 1000,
      default: 100,
    });
    expect(retry.requestBody.content['application/json'].schema.properties.dryRun.type).toBe('boolean');
    expect(retry.requestBody.content['application/json'].schema.properties.dryRun.description).toBeTruthy();
    expect(retry.responses['400']).toBeDefined();

    const cacheClear = spec.paths['/admin/cache/clear'].post;
    expect(cacheClear.requestBody.content['application/json'].schema.properties.batchSize).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 1000,
      default: 100,
    });
    expect(cacheClear.requestBody.content['application/json'].schema.properties.dryRun.type).toBe('boolean');
    expect(cacheClear.requestBody.content['application/json'].schema.properties.dryRun.description).toBeTruthy();
    expect(cacheClear.responses['400']).toBeDefined();

    const migrationsRun = spec.paths['/admin/migrations/run'].post;
    expect(migrationsRun.requestBody.content['application/json'].schema.properties.dryRun.type).toBe('boolean');
    expect(migrationsRun.requestBody.content['application/json'].schema.properties.dryRun.description).toBeTruthy();
    expect(migrationsRun.requestBody.content['application/json'].schema.properties.force.type).toBe('boolean');
    expect(migrationsRun.requestBody.content['application/json'].schema.properties.force.description).toBeTruthy();
    expect(migrationsRun.responses['400']).toBeDefined();
  });
});
