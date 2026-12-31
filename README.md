# Full Stack Lab

PostgreSQL, Express, React and Node app in one repository, deployed on Vercel.

**Live URL:** https://full-stack-lab-seven.vercel.app

## Setup

Needs Node 22 and PostgreSQL. Create a database and a `.env` file:

```
DATABASE_URL=postgresql://user:password@localhost:5432/fullstacklab
JWT_SECRET=a-long-random-string
```

Then:

```bash
npm install
npm run migrate
npm run dev
```

The page runs on http://localhost:5173 and the API on http://localhost:3001.

On Vercel, set `DATABASE_URL` and `JWT_SECRET` in the project settings. Each
deployment runs `db/migrate.js` and then the Vite build.

## Features

- Health page that shows a live query result from PostgreSQL

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Queries the database and lists any missing settings |

Errors are returned as `{ "error": "message", "details": ... }`.

## Schema

- `schema_migrations(name PK, applied_at)`: the migration files already applied

Add schema changes as new numbered files in `db/migrations/`. Each file runs once.

## Structure

- `src/`: React pages, components and the API client
- `server/`: Express routes, controllers, queries and middleware
- `api/index.js`: Vercel entry point for the Express app
- `db/`: migration runner and SQL files
