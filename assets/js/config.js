/* ============================================================
   Configuração do dashboard
   Troque estes valores para apontar para outra planilha/aba.
   ============================================================ */
window.DASHBOARD_CONFIG = {
  // ID da planilha do Google Sheets (o trecho entre /d/ e /edit na URL)
  sheetId: "1RMM3Niaf3E9WVCN3NdfU1Cb4Fuz4VSJjaLUPBdrFldI",

  // Nome EXATO da aba de onde vêm os dados
  sheetName: "Rastreamento",

  // Atualização automática (em minutos). Use 0 para desativar.
  autoRefreshMinutes: 10,

  // Nomes das colunas na planilha (linha de cabeçalho).
  // Se a planilha mudar os títulos, ajuste aqui.
  columns: {
    nf:        "NF",
    statusTrp: "Status TRP",     // "On Time" / "Late Time"
    carrier:   "Carrier",
    pos:       "Pos",            // marketplace
    region:    "Região",
    week:      "Semana",
    days:      "Days to Promised Delivery",
    statusCarrier: "STATUS TRANSPORTADORA",
    uf:        "UF",
  },
};
