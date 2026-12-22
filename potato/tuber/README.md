# Модель «один клубень»

- `tuber-v2h.onnx`: MobileNetV3-large, обучена командой Apron на открытых датасетах. Вход: клубень 448×448 на чёрном фоне. Выход: парша, гниль, позеленение, механика. Приложение показывает только гниль.
- `ort.wasm.min.js`, `ort-wasm-simd-threaded.*`: [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime), Copyright (c) Microsoft Corporation, лицензия MIT.

## Данные, CC BY 4.0

- Diamant: https://data.mendeley.com/datasets/4vty9rz7zw
- A multi-view RGB image dataset of four potato varieties (S. I. Saif, Mst. F. T. Saba, M. S. Kaiser и соавторы): https://data.mendeley.com/datasets/rgn2d2jb7f

Клубень на первом экране (`potato/tuber.webp`) взят из первого датасета: фон убран, цвет чуть осветлён.
Фото в `potato/examples` взяты из второго датасета, у них обрезаны поля. Сорт BARI Alu 7 (Diamant) из него в обучении не участвовал.

## Экзамен: сорт, которого модель не видела

Ровно то, что делает приложение (`eval/potato_tuber_app.py`), на фото BARI Alu 7:

| | Похоже на гниль | Не уверена | Не видно | Просит переснять |
|---|---|---|---|---|
| Здоровые, 514 | 23 | 130 | 361 | 0 |
| Гнилые, 1 433 | 1 287 | 15 | 0 | 131 |

Пороги 0,3 и 0,8 выбраны с оглядкой на этот же сорт, поэтому цифры могут быть немного лучше настоящих.
На мелком красном сорте Lal Pakri модель с тем же рецептом принимала за гнилые 49 % здоровых (порог 0,5).
