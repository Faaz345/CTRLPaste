#!/usr/bin/env node
/**
 * One-time migration: clean up duplicate email records and ensure constraints.
 * Run with: node scripts/fix-duplicate-emails.js
 */

const { Pool } = require("pg");

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("❌ DATABASE_URL not set");
  process.exit(1);
}

const pool = new Pool({ connectionString: DATABASE_URL });

async function run() {
  const client = await pool.connect();
  try {
    console.log("🔍 Checking for duplicate emails...\n");

    // Find all duplicate emails
    const dupes = await client.query(`
      SELECT email, array_agg(id) as ids, array_agg(username) as usernames, COUNT(*) as count
      FROM users
      GROUP BY email
      HAVING COUNT(*) > 1
      ORDER BY email;
    `);

    if (dupes.rows.length === 0) {
      console.log("✅ No duplicate emails found.\n");
    } else {
      console.log(`⚠️  Found ${dupes.rows.length} duplicate email(s):\n`);
      for (const row of dupes.rows) {
        console.log(`  Email: ${row.email}`);
        console.log(`  Usernames: ${row.usernames.join(", ")}`);
        console.log(`  IDs: ${row.ids.join(", ")}`);
        console.log(`  Keeping first record, deleting ${row.count - 1} duplicate(s)...\n`);

        // Keep the first ID (oldest record), delete the rest
        const [keepId, ...deleteIds] = row.ids;
        for (const id of deleteIds) {
          await client.query("DELETE FROM users WHERE id = $1", [id]);
          console.log(`  ✅ Deleted user ${id}`);
        }
      }
    }

    console.log("\n🔍 Verifying email unique constraint...\n");

    // Check if the constraint exists
    const constraint = await client.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'users'::regclass
        AND contype = 'u'
        AND conname = 'users_email_key';
    `);

    if (constraint.rows.length === 0) {
      console.log("⚠️  Email unique constraint missing. Adding it now...");
      await client.query("ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);");
      console.log("✅ Added users_email_key constraint\n");
    } else {
      console.log("✅ Email unique constraint already exists\n");
    }

    console.log("🔍 Verifying username unique index...\n");

    const usernameIndex = await client.query(`
      SELECT indexname
      FROM pg_indexes
      WHERE tablename = 'users'
        AND indexname = 'users_username_lower_idx';
    `);

    if (usernameIndex.rows.length === 0) {
      console.log("⚠️  Username unique index missing. Adding it now...");
      await client.query(`
        CREATE UNIQUE INDEX users_username_lower_idx
        ON users (lower(username))
        WHERE username IS NOT NULL;
      `);
      console.log("✅ Added users_username_lower_idx index\n");
    } else {
      console.log("✅ Username unique index already exists\n");
    }

    console.log("✅ Migration complete. Database is clean.\n");

  } catch (error) {
    console.error("❌ Migration failed:", error.message);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
