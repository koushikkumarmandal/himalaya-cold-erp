CREATE TABLE "bond_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_number" text NOT NULL,
	"receipt_number" text NOT NULL,
	"bond_id" integer NOT NULL,
	"shed_id" integer NOT NULL,
	"farmer_name" text NOT NULL,
	"claimed_packets" integer NOT NULL,
	"storage_rate" numeric(14, 2) NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"payment_method" text DEFAULT 'cash' NOT NULL,
	"payment_status" text DEFAULT 'unpaid' NOT NULL,
	"transaction_reference" text,
	"notes" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bond_claims_claim_number_unique" UNIQUE("claim_number"),
	CONSTRAINT "bond_claims_receipt_number_unique" UNIQUE("receipt_number"),
	CONSTRAINT "bond_claims_pkt_check" CHECK ("bond_claims"."claimed_packets" > 0),
	CONSTRAINT "bond_claims_pay_check" CHECK ("bond_claims"."payment_status" in ('paid','partial','unpaid','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "gatepass_bonds" (
	"id" serial PRIMARY KEY NOT NULL,
	"gatepass_id" integer NOT NULL,
	"bond_id" integer NOT NULL,
	"shed_allocation_id" integer NOT NULL,
	"packet_quantity" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gp_bonds_pkt_check" CHECK ("gatepass_bonds"."packet_quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "gatepass_verifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"gatepass_id" integer NOT NULL,
	"gatekeeper_id" integer,
	"verification_status" text NOT NULL,
	"rejection_reason" text,
	"scanned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gp_verify_status_check" CHECK ("gatepass_verifications"."verification_status" in ('scanned','approved','rejected'))
);
--> statement-breakpoint
CREATE TABLE "gatepasses" (
	"id" serial PRIMARY KEY NOT NULL,
	"gatepass_number" text NOT NULL,
	"receipt_number" text NOT NULL,
	"truck_number" text NOT NULL,
	"driver_name" text,
	"driver_mobile" text,
	"loading_date" date NOT NULL,
	"loading_time" text,
	"total_packets" integer NOT NULL,
	"total_charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"payment_status" text DEFAULT 'paid' NOT NULL,
	"remarks" text,
	"status" text DEFAULT 'pending_verification' NOT NULL,
	"qr_token_hash" text NOT NULL,
	"expires_at" timestamp with time zone,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gatepasses_gatepass_number_unique" UNIQUE("gatepass_number"),
	CONSTRAINT "gatepasses_receipt_number_unique" UNIQUE("receipt_number"),
	CONSTRAINT "gatepasses_qr_token_hash_unique" UNIQUE("qr_token_hash"),
	CONSTRAINT "gatepasses_pkt_check" CHECK ("gatepasses"."total_packets" > 0),
	CONSTRAINT "gatepasses_status_check" CHECK ("gatepasses"."status" in ('draft','pending_verification','exit_approved','rejected','cancelled','expired'))
);
--> statement-breakpoint
ALTER TABLE "shed_allocations" DROP CONSTRAINT "shed_alloc_status_check";--> statement-breakpoint
ALTER TABLE "bonds" ADD COLUMN "farmer_name" text;--> statement-breakpoint
ALTER TABLE "bonds" ADD COLUMN "storage_terms" text;--> statement-breakpoint
ALTER TABLE "bonds" ADD COLUMN "claimed_packets" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bonds" ADD COLUMN "dispatched_packets" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "claim_id" integer;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "payment_status" text DEFAULT 'paid' NOT NULL;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD COLUMN "claim_id" integer;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD COLUMN "allocated_packets" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD COLUMN "remaining_packets" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bond_claims" ADD CONSTRAINT "bond_claims_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bond_claims" ADD CONSTRAINT "bond_claims_shed_id_sheds_id_fk" FOREIGN KEY ("shed_id") REFERENCES "public"."sheds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bond_claims" ADD CONSTRAINT "bond_claims_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gatepass_bonds" ADD CONSTRAINT "gatepass_bonds_gatepass_id_gatepasses_id_fk" FOREIGN KEY ("gatepass_id") REFERENCES "public"."gatepasses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gatepass_bonds" ADD CONSTRAINT "gatepass_bonds_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gatepass_bonds" ADD CONSTRAINT "gatepass_bonds_shed_allocation_id_shed_allocations_id_fk" FOREIGN KEY ("shed_allocation_id") REFERENCES "public"."shed_allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gatepass_verifications" ADD CONSTRAINT "gatepass_verifications_gatepass_id_gatepasses_id_fk" FOREIGN KEY ("gatepass_id") REFERENCES "public"."gatepasses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gatepass_verifications" ADD CONSTRAINT "gatepass_verifications_gatekeeper_id_users_id_fk" FOREIGN KEY ("gatekeeper_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gatepasses" ADD CONSTRAINT "gatepasses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bond_claims_bond_idx" ON "bond_claims" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "bond_claims_shed_idx" ON "bond_claims" USING btree ("shed_id");--> statement-breakpoint
CREATE INDEX "bond_claims_status_idx" ON "bond_claims" USING btree ("payment_status");--> statement-breakpoint
CREATE INDEX "gp_bonds_gp_idx" ON "gatepass_bonds" USING btree ("gatepass_id");--> statement-breakpoint
CREATE INDEX "gp_bonds_bond_idx" ON "gatepass_bonds" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "gp_bonds_alloc_idx" ON "gatepass_bonds" USING btree ("shed_allocation_id");--> statement-breakpoint
CREATE INDEX "gp_verify_gp_idx" ON "gatepass_verifications" USING btree ("gatepass_id");--> statement-breakpoint
CREATE INDEX "gatepasses_status_idx" ON "gatepasses" USING btree ("status");--> statement-breakpoint
CREATE INDEX "gatepasses_truck_idx" ON "gatepasses" USING btree ("truck_number");--> statement-breakpoint
CREATE INDEX "gatepasses_date_idx" ON "gatepasses" USING btree ("loading_date");--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_allocations_claim_id_bond_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."bond_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shed_allocations" ADD CONSTRAINT "shed_alloc_status_check" CHECK ("shed_allocations"."status" in ('active','depleted','reserved','repacking','completed','cancelled'));