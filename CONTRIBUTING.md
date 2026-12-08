# Contributing to Nirman.AI

Thanks for helping. Nirman.AI is early alpha, so small, focused contributions are easiest to review.

## Ways to help

- **Drawings and ground truth.** Public or non-confidential construction drawings (PWD, municipal and
  similar tender sets), ideally with a hand-done takeoff to compare against. Please don't share
  confidential tender documents.
- **Domain review.** Civil engineers and QS professionals checking quantities, IS-code assumptions and
  rate logic.
- **Code.** Pick an item from the [Roadmap](README.md#️-roadmap) or an open issue.

## Development setup

See **Getting Started** in the [README](README.md). Briefly:

```bash
# backend
cd backend && cp .env.example .env   # add your model API key
uv sync && uv run uvicorn app.main:app --reload

# frontend
cd frontend && npm install && npm run dev
```

## Pull requests

1. Open an issue first for anything larger than a small fix, so we can agree on the approach.
2. Keep each PR to one concern, and describe how you tested it. For changes that affect quantities,
   include the drawing and the before/after numbers.
3. Never commit API keys, `sa.json`, `.env` files, the SQLite DB or uploaded drawings (they're gitignored).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
