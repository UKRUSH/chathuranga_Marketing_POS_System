-- Counter sales: the office sells straight from warehouse stock, so a sale no longer always has a vehicle or team.
ALTER TABLE "sales" ALTER COLUMN "vehicle_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales" ALTER COLUMN "team_id" DROP NOT NULL;
