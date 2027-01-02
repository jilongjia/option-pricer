# Reference answers

Prices that did not come from this package, used to check it. Each one is kept
with all its inputs and with where it is from, such as a book and page, a paper,
or another library and its version.

These answers only test the code. When one differs, the reason is found first;
an answer is never edited to make a test pass.

| File | What it holds |
| --- | --- |
| `european-quantlib.json` | 450 European options priced by QuantLib; `european-quantlib.py` writes it |
| `american-quantlib.json` | 375 American options without cash dividends, priced by QuantLib; `american-quantlib.py` writes it |
| `dividends.json` | 112 options with cash dividends, most priced by integration without a grid; `dividends.py` writes it and says how |
| `binary.json` | 344 binary options: 288 priced by QuantLib, and 56 with cash dividends by integration without a grid; `binary.py` writes it |
| `barrier.json` | 576 options with a barrier: 384 priced by QuantLib, 80 with cash dividends by integration without a grid, and 112 looked at every day by Fourier transforms; `barrier.py` writes it and says how |
| `hours.json` | 254 options whose dates have a time of day: 120 priced by QuantLib, with the time changed to a year, and 134 with cash dividends or daily closes by the methods behind `dividends.json` and `barrier.json`; `hours.py` writes it and says how |
| `european-books.json` | Textbook examples, as quoted by another package |
