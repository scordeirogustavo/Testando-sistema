// Gerado por scripts/import-public-datasets.ts — não editar à mão.
// Fontes/licenças: data/public-datasets/README.md
export const PUBLIC_DATASET_MODEL = {
  "generatedAt": "2026-12-19T19:57:10.581Z",
  "means": [
    300.01,
    310.001,
    9.991,
    1536.491,
    40.09,
    107.907,
    6.291,
    0.6,
    0.099,
    4.322
  ],
  "stdDevs": [
    2.005,
    1.487,
    1,
    176.053,
    9.919,
    63.691,
    1.064,
    0.49,
    0.299,
    2.832
  ],
  "weights": [
    0.1798,
    0.0071,
    -0.3501,
    0.2975,
    0.4977,
    0.1447,
    0.3676,
    0.1011,
    -0.0302,
    0.3776
  ],
  "bias": -3.6787,
  "alertThreshold": 0.16,
  "failureModeShares": {
    "TWF": 0.123,
    "HDF": 0.308,
    "PWF": 0.255,
    "OSF": 0.263,
    "RNF": 0.051
  },
  "metrics": {
    "dataset": "AI4I 2020 (sintético)",
    "records": 10000,
    "failures": 339,
    "trainSize": 7999,
    "testSize": 2001,
    "train": {
      "threshold": 0.16,
      "tp": 113,
      "fp": 170,
      "fn": 158,
      "tn": 7558,
      "precision": 0.399,
      "recall": 0.417,
      "f1": 0.408,
      "accuracy": 0.959,
      "auc": 0.843
    },
    "test": {
      "threshold": 0.16,
      "tp": 24,
      "fp": 35,
      "fn": 44,
      "tn": 1898,
      "precision": 0.407,
      "recall": 0.353,
      "f1": 0.378,
      "accuracy": 0.961,
      "auc": 0.779
    },
    "note": "Falha é rara (~3,4%): precisão baixa significa muitos alarmes falsos; AUC mede a separação de risco."
  },
  "sources": [
    {
      "name": "AI4I 2020 Predictive Maintenance Dataset",
      "license": "CC BY 4.0",
      "attribution": "AI4I 2020 Predictive Maintenance Dataset [Dataset]. (2020). UCI Machine Learning Repository. https://doi.org/10.24432/C5HS5C",
      "use": "treino/medição do risco e modos de falha (dado sintético de estudo)"
    },
    {
      "name": "MaintIE",
      "license": "MIT",
      "attribution": "NLP-TLP Group, MaintIE (LREC-Coling 2024), https://github.com/nlp-tlp/maintie",
      "use": "exemplos de texto de ordem de serviço para causa/solução"
    },
    {
      "name": "MaintNorm",
      "license": "MIT",
      "attribution": "Bikaun, Hodkiewicz & Liu (2024), MaintNorm, https://github.com/nlp-tlp/maintnorm",
      "use": "exemplos de texto de ordem de serviço para causa/solução"
    },
    {
      "name": "NASA C-MAPSS",
      "license": "dado público sem licença de redistribuição expressa localizada",
      "attribution": "Saxena & Goebel (2008), NASA Prognostics Center of Excellence",
      "use": "fonte oficial respondeu HTTP 403 na importação; nenhum dado bruto incorporado"
    },
    {
      "name": "Microsoft Azure Predictive Maintenance",
      "license": "sem licença comercial/redistribuição clara",
      "attribution": "Microsoft",
      "use": "NÃO incorporado; só referência de estrutura (máquinas, telemetria, erros, manutenções, falhas)"
    }
  ],
  "examples": [
    {
      "title": "Ferramenta desgastada que falhou",
      "actualFailure": true,
      "actualModes": [
        "TWF",
        "PWF",
        "OSF"
      ],
      "telemetry": {
        "productType": "H",
        "airTemperatureK": 300.7,
        "processTemperatureK": 310.2,
        "rotationalSpeedRpm": 1364,
        "torqueNm": 65.3,
        "toolWearMin": 208
      }
    },
    {
      "title": "Falha por dissipação de calor",
      "actualFailure": true,
      "actualModes": [
        "HDF",
        "OSF"
      ],
      "telemetry": {
        "productType": "L",
        "airTemperatureK": 301.7,
        "processTemperatureK": 309.5,
        "rotationalSpeedRpm": 1298,
        "torqueNm": 65.5,
        "toolWearMin": 229
      }
    },
    {
      "title": "Operação normal sem falha",
      "actualFailure": false,
      "actualModes": [],
      "telemetry": {
        "productType": "M",
        "airTemperatureK": 298.1,
        "processTemperatureK": 308.6,
        "rotationalSpeedRpm": 1551,
        "torqueNm": 42.8,
        "toolWearMin": 0
      }
    }
  ],
  "textExamples": [
    {
      "source": "MaintIE (MIT)",
      "text": "<id> air horn fault"
    },
    {
      "source": "MaintIE (MIT)",
      "text": "<id> air leak"
    },
    {
      "source": "MaintIE (MIT)",
      "text": "<id> air leak near side of door"
    },
    {
      "source": "MaintIE (MIT)",
      "text": "<id> air leaking from line outside"
    },
    {
      "source": "MaintIE (MIT)",
      "text": "<id> air receiver safety valves to be replaced"
    },
    {
      "source": "MaintIE (MIT)",
      "text": "<id> alternator drive leaking"
    },
    {
      "source": "MaintNorm (MIT)",
      "text": "<id> rectify steering fault"
    },
    {
      "source": "MaintNorm (MIT)",
      "text": "<id> replace damaged position <num> tyre and position <num>"
    },
    {
      "source": "MaintNorm (MIT)",
      "text": "<id> replace implement supply hose"
    },
    {
      "source": "MaintNorm (MIT)",
      "text": "<id> repair dragging brakes"
    },
    {
      "source": "MaintNorm (MIT)",
      "text": "<id> replace hydraulic hoses to tow hitch"
    },
    {
      "source": "MaintNorm (MIT)",
      "text": "<id> replace front light wiring"
    }
  ],
  "limits": [
    "AI4I é sintético e de fresadora: não prova desempenho em fábrica real nem em outro tipo de máquina.",
    "Precisão no teste é baixa (falha rara): alerta é triagem para inspeção, não certeza de quebra.",
    "Textos MaintIE/MaintNorm são de mineração, em inglês e abreviados: servem de exemplo, não de causa provável local.",
    "Nenhum dado de estudo entra no histórico de empresa cliente nem altera plano/OS sozinho."
  ]
} as const;
