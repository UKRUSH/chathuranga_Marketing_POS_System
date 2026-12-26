CREATE TABLE "inventory_package_customers" (
	"package_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	CONSTRAINT "inventory_package_customers_package_id_customer_id_pk" PRIMARY KEY("package_id","customer_id")
);
--> statement-breakpoint
ALTER TABLE "inventory_package_customers" ADD CONSTRAINT "inventory_package_customers_package_id_inventory_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."inventory_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_package_customers" ADD CONSTRAINT "inventory_package_customers_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "package_extra_customer" ON "inventory_package_customers" USING btree ("customer_id");