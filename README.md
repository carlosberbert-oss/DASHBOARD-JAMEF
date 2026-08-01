# Dashboard de Entregas — Jamef

Dashboard web que lê **automaticamente** os dados de uma planilha do Google Sheets
e mostra a performance de entregas (no prazo × atraso) por semana, transportadora,
região e marketplace.

- **Sem servidor** — é um site estático (HTML + CSS + JavaScript).
- **Dados ao vivo** — busca a aba direto do Google Sheets a cada carregamento
  (e a cada 10 min, configurável).
- **Hospedável no GitHub Pages** gratuitamente.

---

## 1. Deixe a planilha acessível (passo obrigatório)

Para o dashboard conseguir ler os dados no navegador, a planilha precisa estar
compartilhada para leitura. No Google Sheets:

1. Abra a planilha **Dash fedex**.
2. Clique em **Compartilhar** (canto superior direito).
3. Em **Acesso geral**, selecione **"Qualquer pessoa com o link"** → função **Leitor**.
4. Confirme.

> Alternativa: **Arquivo → Compartilhar → Publicar na Web**.
> Sem isso, o navegador não consegue baixar os dados e o dashboard mostra um aviso.

---

## 2. Configuração

Todos os parâmetros ficam em [`assets/js/config.js`](assets/js/config.js):

```js
window.DASHBOARD_CONFIG = {
  sheetId: "1RMM3Niaf3E9WVCN3NdfU1Cb4Fuz4VSJjaLUPBdrFldI", // ID da planilha
  sheetName: "Rastreamento",                                 // nome da aba
  autoRefreshMinutes: 10,                                     // 0 = desliga
  columns: { /* nomes das colunas na planilha */ },
};
```

- **`sheetId`** — o trecho entre `/d/` e `/edit` na URL da planilha.
- **`sheetName`** — o nome exato da aba (respeitando maiúsculas/acentos).
- **`columns`** — se a planilha renomear colunas, ajuste aqui. O dashboard
  localiza as colunas pelo **nome do cabeçalho**, não pela posição.

---

## 3. Rodar localmente

Como o dashboard faz uma requisição HTTP, abra por um servidor local (não pelo
`file://`):

```bash
# Python
python3 -m http.server 8080
# depois abra http://localhost:8080
```

---

## 4. Publicar no GitHub Pages

Já existe um workflow em [`.github/workflows/pages.yml`](.github/workflows/pages.yml)
que publica automaticamente a cada push na branch.

1. No GitHub: **Settings → Pages → Build and deployment → Source = GitHub Actions**.
2. Faça push. O site fica disponível na URL indicada pelo Actions.

---

## Como os dados são interpretados

- Considera **apenas** linhas cuja coluna **`Status TRP`** seja `On Time` ou `Late Time`.
- **No prazo / Em atraso** vêm dessa coluna.
- **Média de atraso** = média de `Days to Promised Delivery` (em módulo) dos pedidos atrasados.
- **Transportadora** é normalizada (ex.: `FITLOG TRANSPORTES E LOGISTICA LTDA` → `FITLOG`).
- **Região** aceita Norte, Nordeste, Centro-Oeste, Sudeste, Sul; demais valores viram `Outros`.

## Estrutura

```
index.html               # marcação da página
assets/css/styles.css     # estilos (tema claro/escuro)
assets/js/config.js       # configuração (planilha, aba, colunas)
assets/js/app.js          # busca, parsing, KPIs e gráficos (Chart.js)
.github/workflows/pages.yml
```

Gráficos com [Chart.js](https://www.chartjs.org/) (via CDN).
