import rateLimit from 'express-rate-limit';
import { q } from './db.js';

// Limite de tentativas com a contagem no Postgres. Na Vercel cada instância tem a própria memória e ela é
// descartada a toda hora; com o store padrão (memória) o limite quase não valeria.
let ready;
const ensureTable = () => (ready ||= q(`CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY, hits INT NOT NULL, reset_at TIMESTAMPTZ NOT NULL)`).catch(e => { ready = null; throw e; }));

class PgStore {
  constructor(prefix) { this.prefix = prefix; this.localKeys = false; }
  init(options) { this.windowMs = options.windowMs; }
  async increment(key) {
    await ensureTable();
    // De vez em quando limpa as janelas vencidas
    if (Math.random() < 0.01) q('DELETE FROM rate_limits WHERE reset_at < now()').catch(() => {});
    const [r] = await q(`INSERT INTO rate_limits (key, hits, reset_at) VALUES ($1, 1, now() + $2 * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.hits + 1 END,
        reset_at = CASE WHEN rate_limits.reset_at <= now() THEN excluded.reset_at ELSE rate_limits.reset_at END
      RETURNING hits, reset_at`, [this.prefix + key, this.windowMs]);
    return { totalHits: r.hits, resetTime: new Date(r.reset_at) };
  }
  async decrement(key) { await q('UPDATE rate_limits SET hits = greatest(hits - 1, 0) WHERE key=$1', [this.prefix + key]); }
  async resetKey(key) { await q('DELETE FROM rate_limits WHERE key=$1', [this.prefix + key]); }
}

/**
 * @param {string} name prefixo da contagem (cada limitador conta separado)
 * @param {object} opts opções do express-rate-limit (limit, keyGenerator, message...)
 */
export const limiter = (name, opts) => rateLimit({
  windowMs: 15 * 60 * 1000, standardHeaders: true, legacyHeaders: false,
  store: new PgStore(name + ':'),
  // Se o banco falhar, não derruba o login: segue sem limite e registra no log
  passOnStoreError: true,
  message: { error: 'Muitas tentativas. Tente de novo em alguns minutos.' },
  ...opts,
});
