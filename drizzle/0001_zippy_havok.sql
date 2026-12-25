CREATE TABLE "shed_allocations" (
	"id" serial PRIMARY KEY NOT NULL,
	"allocation_number" text NOT NULL,
	"bond_id" integer NOT NULL,
	"farmer_id" integer NOT NULL,
	"shed_id" integer NOT NULL,
	"chamber_id" integer,
	"packet_count" integer NOT NULL,
	"charge_per_packet" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total_charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"payment_method" text DEFAULT 'upi' NOT NULL,
	"payment_status" text DEFAULT 'pending' NOT NULL,
	"upi_txn_ref" text,
	"status" text DEFAULT 'reserved' NOT NULL,
	"vendor_name" text,
	"vehicle_number" text,
	"gate_entry_id" integer,
	"notes" text,
	"allocated_by" integer,
	"allocated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"repacked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shed_allocations_allocation_number_unique" UNIQUE("allocation_number"),
	CONSTRAINT "shed_alloc_packet_check" CHECK ("shed_allocations"."packet_count" > 0),
	CONSTRAINT "shed_alloc_status_check" CHECK ("shed_allocations"."status" in ('reserved','repacking','completed','cancelled'))
);
--> statement-breakpoint
ALTER TABLE "bonds" ADD COLUMN "shelf_label" text;--> statement-breakpoint
ALTER TABLE "bonds" ADD COLUMN "vehicle_number" text;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "upi_id" text DEFAULT 'himalayacold@upi';--> statement-breakpoint
ALTER TABLE "gate_entries" ADD COLUMN "vendor_name" text;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD COLUMN "bill_amount" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD COLUMN "payment_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD COLUMN "verification_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD COLUMN "verified_by" integer;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_allocations_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_allocations_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_allocations_shed_id_sheds_id_fk" FOREIGN KEY ("shed_id") REFERENCES "public"."sheds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_allocations_chamber_id_chambers_id_fk" FOREIGN KEY ("chamber_id") REFERENCES "public"."chambers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_allocations_gate_entry_id_gate_entries_id_fk" FOREIGN KEY ("gate_entry_id") REFERENCES "public"."gate_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_allocations_allocated_by_users_id_fk" FOREIGN KEY ("allocated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shed_alloc_bond_idx" ON "shed_allocations" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "shed_alloc_shed_idx" ON "shed_allocations" USING btree ("shed_id");--> statement-breakpoint
CREATE INDEX "shed_alloc_status_idx" ON "shed_allocations" USING btree ("status");--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;