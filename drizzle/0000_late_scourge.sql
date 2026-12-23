CREATE TABLE "attendance" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_id" integer NOT NULL,
	"date" date NOT NULL,
	"status" text DEFAULT 'present' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_status_check" CHECK ("attendance"."status" in ('present','absent','half_day','leave'))
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"user_email" text,
	"action" text NOT NULL,
	"module" text NOT NULL,
	"entity_id" integer,
	"description" text,
	"metadata" jsonb,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bonds" (
	"id" serial PRIMARY KEY NOT NULL,
	"bond_number" text NOT NULL,
	"season_id" integer NOT NULL,
	"farmer_id" integer NOT NULL,
	"variety" text NOT NULL,
	"deposit_date" date NOT NULL,
	"packet_count" integer NOT NULL,
	"packet_weight_kg" numeric(14, 2) NOT NULL,
	"total_weight_kg" numeric(14, 2) NOT NULL,
	"storage_rate" numeric(14, 2) NOT NULL,
	"storage_charges" numeric(14, 2) NOT NULL,
	"discount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"advance_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"received_packets" integer DEFAULT 0 NOT NULL,
	"released_packets" integer DEFAULT 0 NOT NULL,
	"damaged_packets" integer DEFAULT 0 NOT NULL,
	"missing_packets" integer DEFAULT 0 NOT NULL,
	"remaining_packets" integer DEFAULT 0 NOT NULL,
	"shed_id" integer,
	"chamber_id" integer,
	"location_id" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"qr_code" text,
	"remarks" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bonds_bond_number_unique" UNIQUE("bond_number"),
	CONSTRAINT "bonds_packet_count_check" CHECK ("bonds"."packet_count" > 0 and "bonds"."packet_weight_kg" > 0),
	CONSTRAINT "bonds_amounts_check" CHECK ("bonds"."storage_charges" >= 0 and "bonds"."discount" >= 0 and "bonds"."advance_amount" >= 0),
	CONSTRAINT "bonds_status_check" CHECK ("bonds"."status" in ('draft','pending','active','partially_released','fully_released','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "chambers" (
	"id" serial PRIMARY KEY NOT NULL,
	"shed_id" integer NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"capacity_packets" integer NOT NULL,
	"capacity_kg" numeric(14, 2) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chambers_capacity_check" CHECK ("chambers"."capacity_packets" > 0 and "chambers"."capacity_kg" > 0)
);
--> statement-breakpoint
CREATE TABLE "company_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"company_name" text DEFAULT 'Himalaya Cold Storage' NOT NULL,
	"tagline" text DEFAULT 'Potato Cold Storage & Warehousing',
	"logo_url" text,
	"address" text DEFAULT 'NH-28, Bareilly Road, Uttar Pradesh 243001' NOT NULL,
	"phone" text DEFAULT '+91 98765 43210',
	"email" text DEFAULT 'accounts@himalayacold.in',
	"gstin" text DEFAULT '09ABCDE1234F1Z5',
	"pan" text DEFAULT 'ABCDE1234F',
	"default_tax_rate" numeric(5, 2) DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"bond_terms" text DEFAULT 'Storage charges are payable at the time of release. Goods are stored at the owner''s risk. The cold storage is not liable for loss due to force majeure, natural calamity or inherent decay of produce.',
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drivers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"mobile" text,
	"license_number" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_code" text NOT NULL,
	"full_name" text NOT NULL,
	"mobile" text,
	"address" text,
	"designation" text NOT NULL,
	"department" text,
	"salary" numeric(14, 2) DEFAULT 0 NOT NULL,
	"join_date" date DEFAULT CURRENT_DATE NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employees_employee_code_unique" UNIQUE("employee_code")
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"expense_number" text NOT NULL,
	"category" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"expense_date" date DEFAULT CURRENT_DATE NOT NULL,
	"payment_method" text DEFAULT 'cash' NOT NULL,
	"payee" text,
	"description" text,
	"reference_type" text,
	"reference_id" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_expense_number_unique" UNIQUE("expense_number"),
	CONSTRAINT "expenses_amount_check" CHECK ("expenses"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "farmer_ledgers" (
	"id" serial PRIMARY KEY NOT NULL,
	"farmer_id" integer NOT NULL,
	"bond_id" integer,
	"transaction_date" timestamp with time zone DEFAULT now() NOT NULL,
	"type" text NOT NULL,
	"reference_type" text,
	"reference_id" integer,
	"description" text NOT NULL,
	"debit" numeric(14, 2) DEFAULT 0 NOT NULL,
	"credit" numeric(14, 2) DEFAULT 0 NOT NULL,
	"balance_after" numeric(14, 2) DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "farmers" (
	"id" serial PRIMARY KEY NOT NULL,
	"farmer_code" text NOT NULL,
	"full_name" text NOT NULL,
	"father_name" text,
	"mobile" text NOT NULL,
	"alt_mobile" text,
	"village" text,
	"post_office" text,
	"police_station" text,
	"district" text,
	"state" text,
	"pin_code" text,
	"address" text,
	"photo_url" text,
	"id_document_url" text,
	"bank_name" text,
	"account_number" text,
	"ifsc_code" text,
	"branch_name" text,
	"upi_id" text,
	"registration_date" date DEFAULT CURRENT_DATE NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "farmers_farmer_code_unique" UNIQUE("farmer_code")
);
--> statement-breakpoint
CREATE TABLE "gate_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"gate_number" text NOT NULL,
	"truck_id" integer,
	"vehicle_number" text NOT NULL,
	"driver_name" text,
	"driver_mobile" text,
	"purpose" text DEFAULT 'loading' NOT NULL,
	"farmer_id" integer,
	"bond_id" integer,
	"packet_count" integer DEFAULT 0 NOT NULL,
	"security_staff" text,
	"entry_at" timestamp with time zone DEFAULT now() NOT NULL,
	"exit_at" timestamp with time zone,
	"status" text DEFAULT 'inside' NOT NULL,
	"remarks" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gate_entries_gate_number_unique" UNIQUE("gate_number"),
	CONSTRAINT "gate_entries_status_check" CHECK ("gate_entries"."status" in ('inside','exited'))
);
--> statement-breakpoint
CREATE TABLE "income" (
	"id" serial PRIMARY KEY NOT NULL,
	"income_number" text NOT NULL,
	"category" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"income_date" date DEFAULT CURRENT_DATE NOT NULL,
	"payment_method" text DEFAULT 'cash' NOT NULL,
	"source" text,
	"description" text,
	"reference_type" text,
	"reference_id" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "income_income_number_unique" UNIQUE("income_number"),
	CONSTRAINT "income_amount_check" CHECK ("income"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" serial PRIMARY KEY NOT NULL,
	"packet_id" integer NOT NULL,
	"bond_id" integer NOT NULL,
	"movement_type" text NOT NULL,
	"from_shed_id" integer,
	"from_chamber_id" integer,
	"from_location_id" integer,
	"to_shed_id" integer,
	"to_chamber_id" integer,
	"to_location_id" integer,
	"quantity" integer DEFAULT 1 NOT NULL,
	"weight_kg" numeric(14, 2) NOT NULL,
	"reference_type" text,
	"reference_id" integer,
	"notes" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movements_type_check" CHECK ("inventory_movements"."movement_type" in ('inbound','transfer','release','damage','missing','adjustment'))
);
--> statement-breakpoint
CREATE TABLE "invoice_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"invoice_id" integer NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"quantity" numeric(12, 2) DEFAULT 1 NOT NULL,
	"rate" numeric(14, 2) DEFAULT 0 NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"source_type" text,
	"source_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" serial PRIMARY KEY NOT NULL,
	"invoice_number" text NOT NULL,
	"bond_id" integer,
	"farmer_id" integer NOT NULL,
	"season_id" integer,
	"invoice_date" date DEFAULT CURRENT_DATE NOT NULL,
	"due_date" date,
	"subtotal" numeric(14, 2) DEFAULT 0 NOT NULL,
	"discount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"taxable_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"tax_rate" numeric(5, 2) DEFAULT 0 NOT NULL,
	"tax_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"balance_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'unpaid' NOT NULL,
	"notes" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_invoice_number_unique" UNIQUE("invoice_number"),
	CONSTRAINT "invoices_status_check" CHECK ("invoices"."status" in ('unpaid','partial','paid','cancelled')),
	CONSTRAINT "invoices_amounts_check" CHECK ("invoices"."total_amount" >= 0 and "invoices"."paid_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "labour" (
	"id" serial PRIMARY KEY NOT NULL,
	"labour_code" text NOT NULL,
	"full_name" text NOT NULL,
	"mobile" text,
	"address" text,
	"labour_type" text DEFAULT 'general' NOT NULL,
	"daily_wage" numeric(14, 2) DEFAULT 0 NOT NULL,
	"join_date" date DEFAULT CURRENT_DATE NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "labour_labour_code_unique" UNIQUE("labour_code")
);
--> statement-breakpoint
CREATE TABLE "labour_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"labour_id" integer NOT NULL,
	"work_date" date DEFAULT CURRENT_DATE NOT NULL,
	"work_type" text DEFAULT 'loading' NOT NULL,
	"reference_type" text,
	"reference_id" integer,
	"wage_amount" numeric(14, 2) NOT NULL,
	"amount_paid" numeric(14, 2) DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"payment_method" text,
	"remarks" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "labour_records_wage_check" CHECK ("labour_records"."wage_amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "loading_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"loading_number" text NOT NULL,
	"bond_id" integer NOT NULL,
	"farmer_id" integer NOT NULL,
	"season_id" integer NOT NULL,
	"gate_entry_id" integer,
	"truck_id" integer,
	"vehicle_number" text,
	"driver_name" text,
	"driver_mobile" text,
	"truck_owner" text,
	"variety" text NOT NULL,
	"packet_count" integer NOT NULL,
	"packet_weight_kg" numeric(14, 2) NOT NULL,
	"total_weight_kg" numeric(14, 2) NOT NULL,
	"shed_id" integer NOT NULL,
	"chamber_id" integer NOT NULL,
	"location_id" integer,
	"loading_charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"labour_charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"labour_details" text,
	"supervisor" text,
	"photo_url" text,
	"remarks" text,
	"loaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loading_records_loading_number_unique" UNIQUE("loading_number"),
	CONSTRAINT "loading_packet_check" CHECK ("loading_records"."packet_count" > 0 and "loading_records"."packet_weight_kg" > 0)
);
--> statement-breakpoint
CREATE TABLE "loan_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"loan_id" integer NOT NULL,
	"type" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"principal_component" numeric(14, 2) DEFAULT 0 NOT NULL,
	"interest_component" numeric(14, 2) DEFAULT 0 NOT NULL,
	"transaction_date" date DEFAULT CURRENT_DATE NOT NULL,
	"payment_method" text,
	"reference" text,
	"notes" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loans" (
	"id" serial PRIMARY KEY NOT NULL,
	"loan_number" text NOT NULL,
	"farmer_id" integer NOT NULL,
	"bond_id" integer,
	"principal_amount" numeric(14, 2) NOT NULL,
	"interest_rate" numeric(6, 3) NOT NULL,
	"interest_method" text DEFAULT 'simple' NOT NULL,
	"disbursement_date" date NOT NULL,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_by" integer,
	"approved_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loans_loan_number_unique" UNIQUE("loan_number"),
	CONSTRAINT "loans_principal_check" CHECK ("loans"."principal_amount" > 0),
	CONSTRAINT "loans_interest_check" CHECK ("loans"."interest_rate" >= 0),
	CONSTRAINT "loans_method_check" CHECK ("loans"."interest_method" in ('simple','compound_monthly','flat')),
	CONSTRAINT "loans_status_check" CHECK ("loans"."status" in ('active','closed','overdue'))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"type" text DEFAULT 'info' NOT NULL,
	"link" text,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "number_sequences" (
	"key" text PRIMARY KEY NOT NULL,
	"value" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "packets" (
	"id" serial PRIMARY KEY NOT NULL,
	"packet_code" text NOT NULL,
	"qr_code" text NOT NULL,
	"farmer_id" integer NOT NULL,
	"bond_id" integer NOT NULL,
	"season_id" integer NOT NULL,
	"variety" text NOT NULL,
	"weight_kg" numeric(14, 2) NOT NULL,
	"shed_id" integer,
	"chamber_id" integer,
	"location_id" integer,
	"floor" text,
	"row_label" text,
	"storage_date" date DEFAULT CURRENT_DATE NOT NULL,
	"status" text DEFAULT 'stored' NOT NULL,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "packets_packet_code_unique" UNIQUE("packet_code"),
	CONSTRAINT "packets_status_check" CHECK ("packets"."status" in ('stored','transferred','released','damaged','missing')),
	CONSTRAINT "packets_weight_check" CHECK ("packets"."weight_kg" > 0)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"payment_number" text NOT NULL,
	"farmer_id" integer NOT NULL,
	"bond_id" integer,
	"invoice_id" integer,
	"amount" numeric(14, 2) NOT NULL,
	"method" text DEFAULT 'cash' NOT NULL,
	"reference" text,
	"payment_date" date DEFAULT CURRENT_DATE NOT NULL,
	"notes" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_payment_number_unique" UNIQUE("payment_number"),
	CONSTRAINT "payments_amount_check" CHECK ("payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"module" text NOT NULL,
	"action" text NOT NULL,
	"description" text,
	CONSTRAINT "permissions_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"receipt_number" text NOT NULL,
	"type" text NOT NULL,
	"farmer_id" integer,
	"bond_id" integer,
	"payment_id" integer,
	"amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"payment_method" text,
	"transaction_date" timestamp with time zone DEFAULT now() NOT NULL,
	"description" text,
	"created_by" integer,
	"print_count" integer DEFAULT 0 NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipts_receipt_number_unique" UNIQUE("receipt_number")
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_id" integer NOT NULL,
	"permission_id" integer NOT NULL,
	CONSTRAINT "role_permissions_role_id_permission_id_pk" PRIMARY KEY("role_id","permission_id")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "salary_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_id" integer NOT NULL,
	"month" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"paid_on" date DEFAULT CURRENT_DATE NOT NULL,
	"payment_method" text DEFAULT 'cash' NOT NULL,
	"notes" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seasons" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"status" text DEFAULT 'upcoming' NOT NULL,
	"bond_prefix" text NOT NULL,
	"storage_rate_per_packet" numeric(14, 2) NOT NULL,
	"loading_charge_per_packet" numeric(14, 2) DEFAULT 0 NOT NULL,
	"unloading_charge_per_packet" numeric(14, 2) DEFAULT 0 NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seasons_name_unique" UNIQUE("name"),
	CONSTRAINT "seasons_dates_check" CHECK ("seasons"."end_date" >= "seasons"."start_date"),
	CONSTRAINT "seasons_rates_check" CHECK ("seasons"."storage_rate_per_packet" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sheds" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"capacity_packets" integer NOT NULL,
	"capacity_kg" numeric(14, 2) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sheds_code_unique" UNIQUE("code"),
	CONSTRAINT "sheds_capacity_check" CHECK ("sheds"."capacity_packets" > 0 and "sheds"."capacity_kg" > 0)
);
--> statement-breakpoint
CREATE TABLE "storage_locations" (
	"id" serial PRIMARY KEY NOT NULL,
	"chamber_id" integer NOT NULL,
	"floor" text NOT NULL,
	"row_label" text NOT NULL,
	"capacity_packets" integer NOT NULL,
	"capacity_kg" numeric(14, 2) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trucks" (
	"id" serial PRIMARY KEY NOT NULL,
	"registration_number" text NOT NULL,
	"vehicle_type" text DEFAULT 'Truck' NOT NULL,
	"owner_name" text,
	"owner_mobile" text,
	"capacity_kg" numeric(14, 2),
	"capacity_packets" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trucks_registration_number_unique" UNIQUE("registration_number")
);
--> statement-breakpoint
CREATE TABLE "unloading_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"unloading_number" text NOT NULL,
	"bond_id" integer NOT NULL,
	"farmer_id" integer NOT NULL,
	"season_id" integer NOT NULL,
	"gate_entry_id" integer,
	"truck_id" integer,
	"vehicle_number" text,
	"driver_name" text,
	"driver_mobile" text,
	"release_type" text DEFAULT 'partial' NOT NULL,
	"packet_count" integer NOT NULL,
	"total_weight_kg" numeric(14, 2) NOT NULL,
	"labour_charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"transport_charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total_charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"labour_details" text,
	"supervisor" text,
	"release_authorized_by" text,
	"payment_verified" boolean DEFAULT false NOT NULL,
	"remarks" text,
	"released_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unloading_records_unloading_number_unique" UNIQUE("unloading_number"),
	CONSTRAINT "unloading_packet_check" CHECK ("unloading_records"."packet_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" integer NOT NULL,
	"role_id" integer NOT NULL,
	CONSTRAINT "user_roles_user_id_role_id_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"phone" text,
	"avatar_url" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bonds" ADD CONSTRAINT "bonds_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bonds" ADD CONSTRAINT "bonds_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bonds" ADD CONSTRAINT "bonds_shed_id_sheds_id_fk" FOREIGN KEY ("shed_id") REFERENCES "public"."sheds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bonds" ADD CONSTRAINT "bonds_chamber_id_chambers_id_fk" FOREIGN KEY ("chamber_id") REFERENCES "public"."chambers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bonds" ADD CONSTRAINT "bonds_location_id_storage_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."storage_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bonds" ADD CONSTRAINT "bonds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chambers" ADD CONSTRAINT "chambers_shed_id_sheds_id_fk" FOREIGN KEY ("shed_id") REFERENCES "public"."sheds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farmer_ledgers" ADD CONSTRAINT "farmer_ledgers_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farmer_ledgers" ADD CONSTRAINT "farmer_ledgers_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farmers" ADD CONSTRAINT "farmers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_truck_id_trucks_id_fk" FOREIGN KEY ("truck_id") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "income" ADD CONSTRAINT "income_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_packet_id_packets_id_fk" FOREIGN KEY ("packet_id") REFERENCES "public"."packets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_from_shed_id_sheds_id_fk" FOREIGN KEY ("from_shed_id") REFERENCES "public"."sheds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_from_chamber_id_chambers_id_fk" FOREIGN KEY ("from_chamber_id") REFERENCES "public"."chambers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_from_location_id_storage_locations_id_fk" FOREIGN KEY ("from_location_id") REFERENCES "public"."storage_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_to_shed_id_sheds_id_fk" FOREIGN KEY ("to_shed_id") REFERENCES "public"."sheds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_to_chamber_id_chambers_id_fk" FOREIGN KEY ("to_chamber_id") REFERENCES "public"."chambers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_to_location_id_storage_locations_id_fk" FOREIGN KEY ("to_location_id") REFERENCES "public"."storage_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_labour_id_labour_id_fk" FOREIGN KEY ("labour_id") REFERENCES "public"."labour"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_gate_entry_id_gate_entries_id_fk" FOREIGN KEY ("gate_entry_id") REFERENCES "public"."gate_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_truck_id_trucks_id_fk" FOREIGN KEY ("truck_id") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_shed_id_sheds_id_fk" FOREIGN KEY ("shed_id") REFERENCES "public"."sheds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_chamber_id_chambers_id_fk" FOREIGN KEY ("chamber_id") REFERENCES "public"."chambers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_location_id_storage_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."storage_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_records" ADD CONSTRAINT "loading_records_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan_transactions" ADD CONSTRAINT "loan_transactions_loan_id_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan_transactions" ADD CONSTRAINT "loan_transactions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packets" ADD CONSTRAINT "packets_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packets" ADD CONSTRAINT "packets_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packets" ADD CONSTRAINT "packets_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packets" ADD CONSTRAINT "packets_shed_id_sheds_id_fk" FOREIGN KEY ("shed_id") REFERENCES "public"."sheds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packets" ADD CONSTRAINT "packets_chamber_id_chambers_id_fk" FOREIGN KEY ("chamber_id") REFERENCES "public"."chambers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packets" ADD CONSTRAINT "packets_location_id_storage_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."storage_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."permissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_locations" ADD CONSTRAINT "storage_locations_chamber_id_chambers_id_fk" FOREIGN KEY ("chamber_id") REFERENCES "public"."chambers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unloading_records" ADD CONSTRAINT "unloading_records_bond_id_bonds_id_fk" FOREIGN KEY ("bond_id") REFERENCES "public"."bonds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unloading_records" ADD CONSTRAINT "unloading_records_farmer_id_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."farmers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unloading_records" ADD CONSTRAINT "unloading_records_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unloading_records" ADD CONSTRAINT "unloading_records_gate_entry_id_gate_entries_id_fk" FOREIGN KEY ("gate_entry_id") REFERENCES "public"."gate_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unloading_records" ADD CONSTRAINT "unloading_records_truck_id_trucks_id_fk" FOREIGN KEY ("truck_id") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unloading_records" ADD CONSTRAINT "unloading_records_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_employee_date_unique" ON "attendance" USING btree ("employee_id","date");--> statement-breakpoint
CREATE INDEX "attendance_date_idx" ON "attendance" USING btree ("date");--> statement-breakpoint
CREATE INDEX "audit_logs_module_idx" ON "audit_logs" USING btree ("module");--> statement-breakpoint
CREATE INDEX "audit_logs_date_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "bonds_farmer_idx" ON "bonds" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "bonds_season_idx" ON "bonds" USING btree ("season_id");--> statement-breakpoint
CREATE INDEX "bonds_status_idx" ON "bonds" USING btree ("status");--> statement-breakpoint
CREATE INDEX "bonds_deposit_date_idx" ON "bonds" USING btree ("deposit_date");--> statement-breakpoint
CREATE UNIQUE INDEX "chambers_shed_code_unique" ON "chambers" USING btree ("shed_id","code");--> statement-breakpoint
CREATE INDEX "chambers_shed_idx" ON "chambers" USING btree ("shed_id");--> statement-breakpoint
CREATE INDEX "drivers_mobile_idx" ON "drivers" USING btree ("mobile");--> statement-breakpoint
CREATE INDEX "employees_active_idx" ON "employees" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "expenses_date_idx" ON "expenses" USING btree ("expense_date");--> statement-breakpoint
CREATE INDEX "expenses_category_idx" ON "expenses" USING btree ("category");--> statement-breakpoint
CREATE INDEX "farmer_ledgers_farmer_idx" ON "farmer_ledgers" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "farmer_ledgers_date_idx" ON "farmer_ledgers" USING btree ("transaction_date");--> statement-breakpoint
CREATE INDEX "farmers_name_idx" ON "farmers" USING btree ("full_name");--> statement-breakpoint
CREATE INDEX "farmers_mobile_idx" ON "farmers" USING btree ("mobile");--> statement-breakpoint
CREATE INDEX "farmers_village_idx" ON "farmers" USING btree ("village");--> statement-breakpoint
CREATE INDEX "gate_entries_status_idx" ON "gate_entries" USING btree ("status");--> statement-breakpoint
CREATE INDEX "gate_entries_entry_idx" ON "gate_entries" USING btree ("entry_at");--> statement-breakpoint
CREATE INDEX "gate_entries_vehicle_idx" ON "gate_entries" USING btree ("vehicle_number");--> statement-breakpoint
CREATE INDEX "income_date_idx" ON "income" USING btree ("income_date");--> statement-breakpoint
CREATE INDEX "income_category_idx" ON "income" USING btree ("category");--> statement-breakpoint
CREATE INDEX "inventory_movements_packet_idx" ON "inventory_movements" USING btree ("packet_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_bond_idx" ON "inventory_movements" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_type_idx" ON "inventory_movements" USING btree ("movement_type");--> statement-breakpoint
CREATE INDEX "inventory_movements_date_idx" ON "inventory_movements" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "invoice_items_invoice_idx" ON "invoice_items" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoices_farmer_idx" ON "invoices" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "invoices_bond_idx" ON "invoices" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "invoices_status_idx" ON "invoices" USING btree ("status");--> statement-breakpoint
CREATE INDEX "labour_records_labour_idx" ON "labour_records" USING btree ("labour_id");--> statement-breakpoint
CREATE INDEX "labour_records_date_idx" ON "labour_records" USING btree ("work_date");--> statement-breakpoint
CREATE INDEX "loading_bond_idx" ON "loading_records" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "loading_date_idx" ON "loading_records" USING btree ("loaded_at");--> statement-breakpoint
CREATE INDEX "loan_transactions_loan_idx" ON "loan_transactions" USING btree ("loan_id");--> statement-breakpoint
CREATE INDEX "loans_farmer_idx" ON "loans" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "loans_status_idx" ON "loans" USING btree ("status");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","is_read");--> statement-breakpoint
CREATE INDEX "packets_bond_idx" ON "packets" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "packets_farmer_idx" ON "packets" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "packets_status_idx" ON "packets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "packets_shed_idx" ON "packets" USING btree ("shed_id");--> statement-breakpoint
CREATE INDEX "packets_chamber_idx" ON "packets" USING btree ("chamber_id");--> statement-breakpoint
CREATE INDEX "payments_farmer_idx" ON "payments" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "payments_invoice_idx" ON "payments" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "payments_date_idx" ON "payments" USING btree ("payment_date");--> statement-breakpoint
CREATE INDEX "receipts_farmer_idx" ON "receipts" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "receipts_type_idx" ON "receipts" USING btree ("type");--> statement-breakpoint
CREATE INDEX "receipts_date_idx" ON "receipts" USING btree ("transaction_date");--> statement-breakpoint
CREATE INDEX "salary_payments_employee_idx" ON "salary_payments" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "salary_payments_month_idx" ON "salary_payments" USING btree ("month");--> statement-breakpoint
CREATE UNIQUE INDEX "seasons_current_unique" ON "seasons" USING btree ("is_current") WHERE "seasons"."is_current" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "locations_chamber_floor_row_unique" ON "storage_locations" USING btree ("chamber_id","floor","row_label");--> statement-breakpoint
CREATE INDEX "locations_chamber_idx" ON "storage_locations" USING btree ("chamber_id");--> statement-breakpoint
CREATE INDEX "unloading_bond_idx" ON "unloading_records" USING btree ("bond_id");--> statement-breakpoint
CREATE INDEX "unloading_date_idx" ON "unloading_records" USING btree ("released_at");--> statement-breakpoint
CREATE INDEX "users_active_idx" ON "users" USING btree ("is_active");