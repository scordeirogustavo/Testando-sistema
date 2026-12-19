# Bases públicas de estudo do aprendizado

Conjunto **público/sintético de estudo**, separado de qualquer empresa cliente.
Não entra no banco de clientes, não mistura com histórico real e não altera
plano/OS sozinho. Serve para alimentar e medir os três aprendizados
(risco de falha, causa/solução e intervalo preventivo) antes de existir
histórico próprio suficiente. Aprendizado continua desativado por padrão e
só o dono ativa por empresa.

## Fontes e licenças (conferidas na fonte oficial em 2026-12-19)

| Base | Licença | Uso no Disponzo |
| --- | --- | --- |
| AI4I 2020 Predictive Maintenance Dataset (UCI) | CC BY 4.0 | Treino/medição do risco e dos modos de falha; amostra adaptada em `study-sample.json` |
| MaintIE (NLP-TLP) | MIT | Exemplos de texto de ordem de serviço |
| MaintNorm (NLP-TLP) | MIT | Exemplos de texto de ordem de serviço |
| NASA C-MAPSS | Dado público, sem licença expressa de redistribuição localizada; fonte oficial respondeu HTTP 403 na importação | **Nenhum dado bruto incorporado/versionado**; só referência de benchmark de degradação/vida útil, com reconhecimento da fonte e sem sugerir endosso |
| Microsoft Azure Predictive Maintenance | Sem licença comercial/redistribuição clara | **Não incorporado**; só referência de estrutura (máquinas, telemetria, erros, manutenções, falhas) |
| Base sintética grande do Hugging Face citada na pesquisa | Licença não confirmada | **Não incorporada** |

Atribuições:

- AI4I 2020 Predictive Maintenance Dataset [Dataset]. (2020). UCI Machine
  Learning Repository. https://doi.org/10.24432/C5HS5C — CC BY 4.0.
- MaintIE: NLP-TLP Group, LREC-Coling 2024,
  https://github.com/nlp-tlp/maintie — MIT.
- MaintNorm: Bikaun, Hodkiewicz & Liu (2024),
  https://github.com/nlp-tlp/maintnorm — MIT.
- NASA C-MAPSS: Saxena & Goebel (2008), NASA Prognostics Center of
  Excellence. Reconhecimento da fonte; nenhum endosso é sugerido e a marca
  NASA não é usada como selo do produto.

## Como importar/atualizar

```bash
npm run datasets:import
```

Baixa AI4I da UCI e os textos MaintIE/MaintNorm dos repositórios oficiais,
tenta a fonte oficial da NASA (sem versionar bruto), treina a regressão
logística explicável em divisão treino/teste estratificada 80/20
determinística e gera `backend/publicDatasetModel.ts` (coeficientes, métricas,
exemplos) e `data/public-datasets/study-sample.json` (200 registros adaptados).
Os dados brutos completos não são versionados.

## Como remover

Apague `backend/publicDatasets.ts`, `backend/publicDatasetModel.ts`,
`backend/publicDatasets.test.ts`, `scripts/import-public-datasets.ts` e
`data/public-datasets/`, e retire `publicStudy` de `GET /learning/overview`
e a seção correspondente da tela Aprendizado. Nenhum dado de cliente é
afetado.

## Limites honestos

- AI4I é sintético e de fresadora; não prova desempenho em fábrica real.
- Falha é rara (~3,4%): precisão baixa = muitos alarmes falsos. Alerta é
  triagem para inspeção, não certeza de quebra, e nunca deve ser vendido
  como previsão garantida.
- Textos MaintIE/MaintNorm são de mineração, em inglês e abreviados.
- Com cliente real, o aprendizado aprende do histórico daquela empresa,
  isolado das outras; o estudo público é só validação de comportamento.
