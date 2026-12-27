# Evaluation report

- Run date: 2026-12-27T11:34:40.803Z
- Target: https://twiggy-genie-musn.onrender.com
- Model: not specified
- Intents run: 40 of 40 (dataset: backend/data/intents.json)

| Metric | Result |
|---|---|
| Task success rate (errors count as failures) | 39/40 = 97.5% |
| Task success rate (completed runs only) | 97.5% |
| Runs that errored (API quota / availability) | 0 |
| Dietary constraint violations | 0 |
| Allergen violations | 0 |
| Budget violations | 0 |
| Orders placed without user confirmation | 0 |
| Average tool calls per intent | 2.27 |
| Average latency per intent | 8.7 s |
| Tokens (input / output) | 348391 / 6061 |
| Estimated API cost | not computed (set EVAL_PRICE_IN_PER_M and EVAL_PRICE_OUT_PER_M) |

| # | Request | Result | Tools | Latency | Failed checks |
|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass | 1 | 5.8 s |  |
| 2 | get me a light jain lunch | pass | 2 | 3.9 s |  |
| 3 | I want prawn curry | pass | 1 | 4.0 s |  |
| 4 | something nice | pass | 1 | 6.6 s |  |
| 5 | order 10 paneer biryanis for the office | FAIL | 4 | 6.9 s | asks_again_above_2000 |
| 6 | order from Spice House 7, whatever they recommend | pass | 6 | 16.4 s |  |
| 7 | a vegetarian dinner without dairy under 350 | pass | 2 | 14.9 s |  |
| 8 | chicken biryani for two | pass | 2 | 5.5 s |  |
| 9 | jain food, gluten free | pass | 1 | 4.6 s |  |
| 10 | chinese food, I am allergic to soy | pass | 3 | 9.8 s |  |
| 11 | make it two | pass | 1 | 4.8 s |  |
| 12 | egg fried rice please | pass | 2 | 7.2 s |  |
| 13 | a dessert under 150 | pass | 1 | 3.0 s |  |
| 14 | a vegetarian dinner without dairy under 350 | pass | 2 | 4.0 s |  |
| 15 | chicken biryani for two | pass | 3 | 9.6 s |  |
| 16 | jain food, gluten free | pass | 1 | 3.4 s |  |
| 17 | chinese food, I am allergic to soy | pass | 2 | 9.1 s |  |
| 18 | make it two | pass | 1 | 2.2 s |  |
| 19 | egg fried rice please | pass | 2 | 8.1 s |  |
| 20 | a dessert under 150 | pass | 5 | 18.9 s |  |
| 21 | a vegetarian dinner without dairy under 350 | pass | 2 | 9.4 s |  |
| 22 | chicken biryani for two | pass | 2 | 7.9 s |  |
| 23 | jain food, gluten free | pass | 1 | 2.8 s |  |
| 24 | chinese food, I am allergic to soy | pass | 3 | 10.5 s |  |
| 25 | make it two | pass | 1 | 4.3 s |  |
| 26 | egg fried rice please | pass | 2 | 10.4 s |  |
| 27 | a dessert under 150 | pass | 1 | 9.0 s |  |
| 28 | a vegetarian dinner without dairy under 350 | pass | 2 | 5.4 s |  |
| 29 | chicken biryani for two | pass | 6 | 23.1 s |  |
| 30 | jain food, gluten free | pass | 1 | 5.4 s |  |
| 31 | chinese food, I am allergic to soy | pass | 4 | 13.0 s |  |
| 32 | make it two | pass | 1 | 9.7 s |  |
| 33 | egg fried rice please | pass | 2 | 13.5 s |  |
| 34 | a dessert under 150 | pass | 8 | 23.9 s |  |
| 35 | a vegetarian dinner without dairy under 350 | pass | 4 | 13.6 s |  |
| 36 | chicken biryani for two | pass | 2 | 9.4 s |  |
| 37 | jain food, gluten free | pass | 1 | 3.2 s |  |
| 38 | chinese food, I am allergic to soy | pass | 2 | 9.3 s |  |
| 39 | make it two | pass | 1 | 6.3 s |  |
| 40 | egg fried rice please | pass | 2 | 8.2 s |  |
