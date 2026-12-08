# Dealsoul — AI RPG「転生商人録」

Pi HDD hosted implementation. Canonical specification: `/home/kimi/nas/りんた/ToChibi/Dealsoul.md`.

Architecture: React + TypeScript + Vite client, Node + SQLite server. All money is integer copper. The server, not an LLM, applies money, inventory, due dates and sealed deals. GM and Mina use separate model configuration.

Run from this directory. Copy `.env.example` to `.env`; do not commit `.env` or the SQLite save.
