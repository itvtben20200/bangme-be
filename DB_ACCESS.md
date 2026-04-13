# Database Access — Git Bash Cheatsheet

## Connect

```bash
# Connect interactively
/c/Program\ Files/PostgreSQL/18/bin/psql -U postgres -d bangme_db
# Password: postgres
```

Add to PATH so you can just type `psql` (paste in `~/.bashrc`):
```bash
export PATH=$PATH:"/c/Program Files/PostgreSQL/18/bin"
```

---

## Common Queries

```sql
-- List all tables
\dt

-- Count users by role
SELECT role, COUNT(*) FROM "User" GROUP BY role;

-- List all users
SELECT id, username, email, role, "isBanned", "createdAt" FROM "User" ORDER BY "createdAt" DESC;

-- List all creators
SELECT u.username, u.email, cp."totalEarningsUsd", cp."monthlySubPrice"
FROM "User" u
JOIN "CreatorProfile" cp ON cp."userId" = u.id;

-- List wallets
SELECT u.username, w.balance FROM "Wallet" w JOIN "User" u ON u.id = w."userId";

-- Ban a user
UPDATE "User" SET "isBanned" = true WHERE username = 'someuser';

-- Delete a user
DELETE FROM "User" WHERE username = 'someuser';

-- Exit psql
\q
```

---

## One-liner Commands (no interactive session)

```bash
PSQL="/c/Program Files/PostgreSQL/18/bin/psql -U postgres -d bangme_db"

# Count users by role
"$PSQL" -c "SELECT role, COUNT(*) FROM \"User\" GROUP BY role;"

# List all users
"$PSQL" -c "SELECT username, email, role, \"isBanned\" FROM \"User\" ORDER BY \"createdAt\" DESC;"

# List creators
"$PSQL" -c "SELECT u.username, cp.\"totalEarningsUsd\" FROM \"User\" u JOIN \"CreatorProfile\" cp ON cp.\"userId\" = u.id;"
```

---

## Prisma Studio (GUI — no password needed)

```bash
npx prisma studio
# Opens at http://localhost:5555
```

---

## Prisma CLI

```bash
# Re-run migrations after schema changes
npx prisma migrate dev --name <migration_name>

# Reset database (WARNING: deletes all data)
npx prisma migrate reset

# Generate Prisma client after schema changes
npx prisma generate

# Open Prisma Studio
npx prisma studio
```
