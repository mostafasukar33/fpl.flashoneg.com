import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

/**
 * Brain: Durable Object واحد بـ SQLite جواه.
 * هيشيل الحالة اللي محتاجة تبقى متسقة 100% (الاشتراكات، منع تكرار الإشعارات، آخر تشغيلة للمحرك...).
 * في المرحلة 0 فيه جدول meta بس.
 */
export class Brain extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)');
  }

  async setMeta(k: string, v: unknown): Promise<void> {
    this.sql.exec(
      'INSERT INTO meta (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at',
      k,
      JSON.stringify(v),
      Date.now(),
    );
  }

  async getMeta<T = unknown>(k: string): Promise<{ v: T; updatedAt: number } | null> {
    const row = this.sql.exec<{ v: string; updated_at: number }>('SELECT v, updated_at FROM meta WHERE k = ?', k).toArray()[0];
    return row ? { v: JSON.parse(row.v) as T, updatedAt: row.updated_at } : null;
  }

  async incr(k: string): Promise<number> {
    const cur = (await this.getMeta<number>(k))?.v ?? 0;
    await this.setMeta(k, cur + 1);
    return cur + 1;
  }
}
