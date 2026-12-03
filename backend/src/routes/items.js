import { Router } from 'express';
import { q, pool } from '../db.js';
const r = Router();
// Texto opcional vindo do app: vira string aparada, com tamanho máximo
const str = (v, max = 120) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null);
// A pasta precisa ser do próprio usuário
const ownFolder = async (userId, id) => id == null || id === '' || (await q('SELECT 1 FROM folders WHERE id=$1 AND user_id=$2', [id, userId])).length > 0;
r.get('/', async (req, res) => res.json(await q(`SELECT i.*, (SELECT url FROM catalog_photos p WHERE p.model_id=i.model_id AND p.status='aprovado' LIMIT 1) AS ref_photo
  FROM items i WHERE user_id=$1 ORDER BY created_at DESC`, [req.user.id])));
r.get('/:id', async (req, res) => { const [it] = await q('SELECT * FROM items WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]); it ? res.json(it) : res.sendStatus(404); });
// Mesma variante soma +1; parecida entra como nova
r.post('/', async (req, res) => {
  const d = req.body || {}, u = req.user.id;
  const model = str(d.model);
  if (!model) return res.status(400).json({ error: 'Informe o modelo' });
  if (!(await ownFolder(u, d.folder_id))) return res.status(400).json({ error: 'Pasta não encontrada' });
  const price = d.price === '' || d.price == null ? null : Number(String(d.price).replace(',', '.'));
  const [same] = d.forceNew ? [] : await q(`SELECT * FROM items WHERE user_id=$1 AND ((toy_code IS NOT NULL AND toy_code=$2) OR (toy_code IS NULL AND lower(brand)=lower($3) AND lower(model)=lower($4) AND coalesce(lower(series),'')=coalesce(lower($5),'') AND coalesce(scale,'')=coalesce($6,''))) LIMIT 1`, [u, str(d.toy_code, 20), str(d.brand, 60) || '', model, str(d.series), str(d.scale, 20)]);
  if (same) {
    const [it] = await q('UPDATE items SET qty = qty + 1, avg_price = CASE WHEN $2::numeric IS NULL THEN avg_price ELSE round(((coalesce(avg_price,$2) * qty) + $2) / (qty + 1), 2) END, photo_url = coalesce(photo_url, $3) WHERE id = $1 RETURNING *', [same.id, price, d.photo_url || null]);
    return res.json({ grouped: true, item: it });
  }
  // Cadastros simultâneos da mesma pessoa entram em fila (trava por usuário na transação),
  // assim dois carros nunca pegam o mesmo número
  const c = await pool.connect();
  let it;
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock($1::bigint)', [u]);
    [it] = (await c.query(`INSERT INTO items (user_id, num, brand, model, year, series, scale, toy_code, avg_price, photo_url, folder_id, loose, model_id)
        SELECT $1, coalesce(max(num),0)+1, $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12 FROM items WHERE user_id=$1 RETURNING *`,
      [u, str(d.brand, 60) || '', model, str(d.year, 10), str(d.series), str(d.scale, 20), str(d.toy_code, 20), price, str(d.photo_url, 1000), d.folder_id || null, !!d.loose, d.model_id || null])).rows;
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  await q('DELETE FROM wishlist WHERE user_id=$1 AND lower(brand)=lower($2) AND lower(model)=lower($3)', [u, it.brand, it.model]);
  res.status(201).json({ grouped: false, item: it });
});
r.patch('/:id', async (req, res) => {
  const allowed = ['brand', 'model', 'year', 'series', 'scale', 'avg_price', 'photo_url', 'folder_id', 'qty', 'toy_code'];
  const keys = Object.keys(req.body).filter(k => allowed.includes(k));
  if (!keys.length) return res.status(400).json({ error: 'Nada para alterar' });
  if (keys.includes('qty') && !(Number(req.body.qty) >= 1)) return res.status(400).json({ error: 'Quantidade mínima é 1' });
  if (keys.includes('model') && !str(req.body.model)) return res.status(400).json({ error: 'Informe o modelo' });
  if (keys.includes('folder_id') && !(await ownFolder(req.user.id, req.body.folder_id))) return res.status(400).json({ error: 'Pasta não encontrada' });
  const [it] = await q('UPDATE items SET ' + keys.map((k, i) => k + ' = $' + (i + 3)).join(', ') + ' WHERE id = $1 AND user_id = $2 RETURNING *', [req.params.id, req.user.id, ...keys.map(k => req.body[k] === '' ? null : req.body[k])]);
  it ? res.json(it) : res.sendStatus(404);
});
r.delete('/:id', async (req, res) => { await q('DELETE FROM items WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]); res.sendStatus(204); });
export default r;
