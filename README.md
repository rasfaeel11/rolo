# Rolo

> ⚡ Da ideia ao app pronto em menos de 15 minutos, e no ar em 20. Feito com o Claude Code.

Controle de compra e venda para um usuário só, feito para a tela do iPhone. Roda no Cloudflare Workers, com banco D1 (SQLite) e fotos no KV.

## Como as contas são feitas

- **Custo total** = valor pago + custos adicionais do produto.
- **Lucro da venda** = valor recebido − custo total. Conta no dia da venda.
- **Lucro do período** = lucro das vendas − despesas gerais.
- **Caixa** = dinheiro que você colocou + vendas − compras − custos − despesas − dinheiro que tirou.
- **Seu dinheiro no rolo** = caixa + estoque (pelo custo, não pelo valor-alvo).
- **Troca** = valor do que você recebeu + volta em dinheiro − custo do que saiu. Só a volta mexe no caixa; o produto recebido entra no estoque custando o valor combinado.
- Semana vai de segunda a domingo.

## Comandos

- `npm install`: instala as ferramentas
- `npm run dev`: roda no computador em http://localhost:8787
- `npm test`: confere as contas
- `npm run deploy`: atualiza o banco e publica

No Windows, se `npm run dev` der "internal error", a pasta tem um caminho longo demais. Mova o projeto para um caminho curto.

## Esqueci a senha

Isto apaga só a senha e os acessos; os dados ficam. Depois abra o app e crie outra na hora:

    npx wrangler d1 execute rolo --remote --command "DELETE FROM auth; DELETE FROM sessions;"
