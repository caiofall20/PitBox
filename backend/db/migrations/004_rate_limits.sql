-- Contagem do limite de tentativas (login, cadastro, nova senha). Fica no banco porque na Vercel
-- cada instância tem a própria memória. O app também cria a tabela sozinho se ela não existir.
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  hits INT NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);
