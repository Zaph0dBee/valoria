export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type TransactionKind = 'receita' | 'despesa' | 'reserva' | 'transferencia';
/** Categorias nunca são de transferência. */
export type CategoryKind = Exclude<TransactionKind, 'transferencia'>;
export type TransferReason = 'pro_labore' | 'lucros' | 'aporte_capital' | 'outro';
export type ImportSource = 'manual' | 'csv' | 'ofx';
export type ImportStatus = 'pending' | 'processed' | 'failed';
export type CategoryGroup = 'necessidades' | 'construcao' | 'estilo' | 'livre';
export type PlanningRecurrence = 'none' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';
export type ExpenseNature = 'fixa' | 'variavel';
export type ProfileKind = 'pf' | 'pj';

export type Database = {
  public: {
    Tables: {
      financial_profiles: {
        Row: {
          id: string;
          user_id: string;
          kind: ProfileKind;
          name: string;
          document: string | null;
          color: string;
          archived: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind: ProfileKind;
          name: string;
          document?: string | null;
          color?: string;
          archived?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          kind?: ProfileKind;
          name?: string;
          document?: string | null;
          color?: string;
          archived?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          currency: string;
          timezone: string;
          onboarded_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          currency?: string;
          timezone?: string;
          onboarded_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          currency?: string;
          timezone?: string;
          onboarded_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          name: string;
          kind: CategoryKind;
          color: string;
          icon: string | null;
          sort_order: number;
          archived: boolean;
          group: CategoryGroup | null;
          planned_amount: number | null;
          recurrence: PlanningRecurrence;
          day_of_month: number | null;
          expense_nature: ExpenseNature | null;
          include_in_budget: boolean;
          planning_notes: string | null;
          default_reserve_id: string | null;
          is_tax: boolean;
          exclude_from_result: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id?: string;
          name: string;
          kind: CategoryKind;
          is_tax?: boolean;
          exclude_from_result?: boolean;
          color?: string;
          icon?: string | null;
          sort_order?: number;
          archived?: boolean;
          group?: CategoryGroup | null;
          planned_amount?: number | null;
          recurrence?: PlanningRecurrence;
          day_of_month?: number | null;
          expense_nature?: ExpenseNature | null;
          include_in_budget?: boolean;
          planning_notes?: string | null;
          default_reserve_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          name?: string;
          kind?: CategoryKind;
          is_tax?: boolean;
          exclude_from_result?: boolean;
          color?: string;
          icon?: string | null;
          sort_order?: number;
          archived?: boolean;
          group?: CategoryGroup | null;
          planned_amount?: number | null;
          recurrence?: PlanningRecurrence;
          day_of_month?: number | null;
          expense_nature?: ExpenseNature | null;
          include_in_budget?: boolean;
          planning_notes?: string | null;
          default_reserve_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      subcategories: {
        Row: {
          id: string;
          category_id: string;
          user_id: string;
          name: string;
          sort_order: number;
          archived: boolean;
          group_override: CategoryGroup | null;
          planned_amount: number | null;
          recurrence: PlanningRecurrence;
          day_of_month: number | null;
          expense_nature: ExpenseNature | null;
          include_in_budget: boolean;
          planning_notes: string | null;
          default_reserve_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          category_id: string;
          user_id: string;
          name: string;
          sort_order?: number;
          archived?: boolean;
          group_override?: CategoryGroup | null;
          planned_amount?: number | null;
          recurrence?: PlanningRecurrence;
          day_of_month?: number | null;
          expense_nature?: ExpenseNature | null;
          include_in_budget?: boolean;
          planning_notes?: string | null;
          default_reserve_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          category_id?: string;
          user_id?: string;
          name?: string;
          sort_order?: number;
          archived?: boolean;
          group_override?: CategoryGroup | null;
          planned_amount?: number | null;
          recurrence?: PlanningRecurrence;
          day_of_month?: number | null;
          expense_nature?: ExpenseNature | null;
          include_in_budget?: boolean;
          planning_notes?: string | null;
          default_reserve_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'subcategories_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      transactions: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          occurred_on: string;
          amount: number;
          kind: TransactionKind;
          category_id: string | null;
          subcategory_id: string | null;
          description: string;
          notes: string | null;
          source: ImportSource;
          import_id: string | null;
          reserve_id: string | null;
          counterpart_profile_id: string | null;
          transfer_reason: TransferReason | null;
          recurring_rule_id: string | null;
          recurring_occurrence_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id?: string;
          occurred_on: string;
          amount: number;
          kind: TransactionKind;
          category_id?: string | null;
          subcategory_id?: string | null;
          description: string;
          notes?: string | null;
          source?: ImportSource;
          import_id?: string | null;
          reserve_id?: string | null;
          counterpart_profile_id?: string | null;
          transfer_reason?: TransferReason | null;
          recurring_rule_id?: string | null;
          recurring_occurrence_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          occurred_on?: string;
          amount?: number;
          kind?: TransactionKind;
          category_id?: string | null;
          subcategory_id?: string | null;
          description?: string;
          notes?: string | null;
          source?: ImportSource;
          import_id?: string | null;
          reserve_id?: string | null;
          counterpart_profile_id?: string | null;
          transfer_reason?: TransferReason | null;
          recurring_rule_id?: string | null;
          recurring_occurrence_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'transactions_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transactions_subcategory_id_fkey';
            columns: ['subcategory_id'];
            isOneToOne: false;
            referencedRelation: 'subcategories';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_import';
            columns: ['import_id'];
            isOneToOne: false;
            referencedRelation: 'imports';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transactions_reserve_id_fkey';
            columns: ['reserve_id'];
            isOneToOne: false;
            referencedRelation: 'reserves';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transactions_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'financial_profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transactions_recurring_rule_id_fkey';
            columns: ['recurring_rule_id'];
            isOneToOne: false;
            referencedRelation: 'recurring_transactions';
            referencedColumns: ['id'];
          },
        ];
      };
      category_rules: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          pattern: string;
          category_id: string;
          subcategory_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id: string;
          pattern: string;
          category_id: string;
          subcategory_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          pattern?: string;
          category_id?: string;
          subcategory_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'category_rules_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'category_rules_subcategory_id_fkey';
            columns: ['subcategory_id'];
            isOneToOne: false;
            referencedRelation: 'subcategories';
            referencedColumns: ['id'];
          },
        ];
      };
      spending_actions: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          action: 'substituir' | 'diminuir' | 'cortar';
          target_type: 'estabelecimento' | 'categoria';
          target_key: string;
          rule_id: string;
          category_id: string | null;
          label: string;
          status: 'feito' | 'mantenho';
          baseline_monthly: number | null;
          decided_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id: string;
          action: 'substituir' | 'diminuir' | 'cortar';
          target_type: 'estabelecimento' | 'categoria';
          target_key: string;
          rule_id: string;
          category_id?: string | null;
          label: string;
          status: 'feito' | 'mantenho';
          baseline_monthly?: number | null;
          decided_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          action?: 'substituir' | 'diminuir' | 'cortar';
          target_type?: 'estabelecimento' | 'categoria';
          target_key?: string;
          rule_id?: string;
          category_id?: string | null;
          label?: string;
          status?: 'feito' | 'mantenho';
          baseline_monthly?: number | null;
          decided_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'spending_actions_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      recurring_transactions: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          name: string;
          kind: TransactionKind;
          amount: number;
          category_id: string | null;
          subcategory_id: string | null;
          reserve_id: string | null;
          frequency: 'weekly' | 'biweekly' | 'monthly' | 'yearly';
          day_of_month: number | null;
          month_of_year: number | null;
          starts_on: string;
          ends_on: string | null;
          auto_generate: boolean;
          active: boolean;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id?: string;
          name: string;
          kind: TransactionKind;
          amount: number;
          category_id?: string | null;
          subcategory_id?: string | null;
          reserve_id?: string | null;
          frequency?: 'weekly' | 'biweekly' | 'monthly' | 'yearly';
          day_of_month?: number | null;
          month_of_year?: number | null;
          starts_on?: string;
          ends_on?: string | null;
          auto_generate?: boolean;
          active?: boolean;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          name?: string;
          kind?: TransactionKind;
          amount?: number;
          category_id?: string | null;
          subcategory_id?: string | null;
          reserve_id?: string | null;
          frequency?: 'weekly' | 'biweekly' | 'monthly' | 'yearly';
          day_of_month?: number | null;
          month_of_year?: number | null;
          starts_on?: string;
          ends_on?: string | null;
          auto_generate?: boolean;
          active?: boolean;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      budgets: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          category_id: string;
          year: number;
          month: number;
          planned_amount: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id?: string;
          category_id: string;
          year: number;
          month: number;
          planned_amount: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          category_id?: string;
          year?: number;
          month?: number;
          planned_amount?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'budgets_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      reserves: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          target_amount: number;
          current_amount: number;
          starting_amount: number;
          target_date: string | null;
          color: string;
          archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          target_amount: number;
          current_amount?: number;
          starting_amount?: number;
          target_date?: string | null;
          color?: string;
          archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          target_amount?: number;
          current_amount?: number;
          starting_amount?: number;
          target_date?: string | null;
          color?: string;
          archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      monthly_balances: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          year: number;
          month: number;
          opening_balance: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id?: string;
          year: number;
          month: number;
          opening_balance?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          year?: number;
          month?: number;
          opening_balance?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      imports: {
        Row: {
          id: string;
          user_id: string;
          profile_id: string;
          source: ImportSource;
          filename: string | null;
          status: ImportStatus;
          transactions_count: number;
          error_message: string | null;
          created_at: string;
          processed_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          profile_id?: string;
          source: ImportSource;
          filename?: string | null;
          status?: ImportStatus;
          transactions_count?: number;
          error_message?: string | null;
          created_at?: string;
          processed_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          profile_id?: string;
          source?: ImportSource;
          filename?: string | null;
          status?: ImportStatus;
          transactions_count?: number;
          error_message?: string | null;
          created_at?: string;
          processed_at?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      monthly_summary: {
        Row: {
          user_id: string;
          month: string;
          year: number;
          month_num: number;
          total_receita: number;
          total_despesa: number;
          total_reserva: number;
          resultado_liquido: number;
          transactions_count: number;
          resultado_operacional: number;
        };
        Relationships: [];
      };
      category_breakdown: {
        Row: {
          user_id: string;
          month: string;
          category_id: string | null;
          category_name: string | null;
          category_color: string | null;
          kind: TransactionKind | null;
          total: number;
          transactions_count: number;
          profile_id: string;
          exclude_from_result: boolean;
        };
        Relationships: [];
      };
      nce_distribution: {
        Row: {
          user_id: string;
          month: string;
          group_name: CategoryGroup | null;
          total: number;
          transactions_count: number;
          profile_id: string;
        };
        Relationships: [];
      };
    };
    Functions: {
      seed_default_categories: {
        Args: { target_user: string };
        Returns: undefined;
      };
      apply_pj_template: {
        Args: { target_profile: string };
        Returns: undefined;
      };
      delete_company: {
        Args: { target_profile: string };
        Returns: undefined;
      };
      get_monthly_financial_summary: {
        Args: { target_year: number; target_month: number; target_profile?: string | null };
        Returns: {
          month: string;
          saldo_inicial: number;
          total_receita: number;
          total_despesa: number;
          resultado_operacional: number;
          total_aportes: number;
          disponivel_antes_aportes: number;
          saldo_final: number;
          transactions_count: number;
          transf_recebidas: number;
          transf_enviadas: number;
          entradas_transferidas: number;
          pro_labore_pago: number;
          lucros_distribuidos: number;
        }[];
      };
      register_profit_distribution: {
        Args: {
          target_profile: string;
          profit_amount: number;
          profit_date: string;
          profit_description: string;
          only_available?: boolean;
        };
        Returns: string;
      };
      get_monthly_summaries: {
        Args: { start_month: string; months: number };
        Returns: (Database['public']['Functions']['get_monthly_financial_summary']['Returns'][number] & {
          profile_id: string | null;
        })[];
      };
    };
    Enums: {
      transaction_kind: TransactionKind;
      import_source: ImportSource;
      import_status: ImportStatus;
      category_group: CategoryGroup;
      profile_kind: ProfileKind;
      transfer_reason: TransferReason;
    };
    CompositeTypes: Record<never, never>;
  };
};

export type Profile = Database['public']['Tables']['profiles']['Row'];
export type Category = Database['public']['Tables']['categories']['Row'];
export type Subcategory = Database['public']['Tables']['subcategories']['Row'];
export type Transaction = Database['public']['Tables']['transactions']['Row'];
export type Budget = Database['public']['Tables']['budgets']['Row'];
export type Reserve = Database['public']['Tables']['reserves']['Row'];
export type MonthlyBalance = Database['public']['Tables']['monthly_balances']['Row'];
export type Import = Database['public']['Tables']['imports']['Row'];
export type CategoryRule = Database['public']['Tables']['category_rules']['Row'];
export type PlannedBill = Database['public']['Tables']['recurring_transactions']['Row'];
export type FinancialProfile = Database['public']['Tables']['financial_profiles']['Row'];
