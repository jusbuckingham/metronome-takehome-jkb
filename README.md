# Metronome Take-Home — Jus K. Buckingham

## Setup
cp .env.example .env
# add your METRONOME_BEARER_TOKEN
pnpm install

## Generate Example Invoice
pnpm ingest:match

## Generate Random Usage
pnpm ingest:random

See docs/ for QBO integration design.
