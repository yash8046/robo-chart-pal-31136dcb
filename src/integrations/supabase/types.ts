export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      abuse_events: {
        Row: {
          country: string | null
          created_at: string
          event_type: string
          fingerprint_hash: string | null
          function_name: string | null
          id: string
          ip_hash: string | null
          metadata: NonNullable<Json>
          severity: string
          ua_hash: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          created_at?: string
          event_type: string
          fingerprint_hash?: string | null
          function_name?: string | null
          id?: string
          ip_hash?: string | null
          metadata?: NonNullable<Json>
          severity?: string
          ua_hash?: string | null
          user_id?: string | null
        }
        Update: {
          country?: string | null
          created_at?: string
          event_type?: string
          fingerprint_hash?: string | null
          function_name?: string | null
          id?: string
          ip_hash?: string | null
          metadata?: NonNullable<Json>
          severity?: string
          ua_hash?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      abuse_reports: {
        Row: {
          category: string
          context: NonNullable<Json>
          created_at: string
          id: string
          reason: string
          reporter_id: string | null
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          reason: string
          reporter_id?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_user_id?: string | null
        }
        Update: {
          category?: string
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_user_id?: string | null
        }
        Relationships: []
      }
      account_deletion_requests: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          completed_at: string | null
          created_at: string
          email: string | null
          id: string
          platform: string | null
          reason: string | null
          requested_at: string
          scheduled_purge_at: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          completed_at?: string | null
          created_at?: string
          email?: string | null
          id?: string
          platform?: string | null
          reason?: string | null
          requested_at?: string
          scheduled_purge_at?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          completed_at?: string | null
          created_at?: string
          email?: string | null
          id?: string
          platform?: string | null
          reason?: string | null
          requested_at?: string
          scheduled_purge_at?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ad_system_config: {
        Row: {
          config: NonNullable<Json>
          id: number
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          id?: number
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          config?: NonNullable<Json>
          id?: number
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: []
      }
      admin_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          ip_address: string | null
          metadata: NonNullable<Json>
          target_id: string | null
          target_type: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      admin_daily_stats: {
        Row: {
          computed_at: string
          dau: number
          day: string
          events: number
          new_users: number
          returning_users: number
          reward_claimers: number
          reward_claims: number
          sessions: number
          traders: number
          trades: number
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          dau?: number
          day: string
          events?: number
          new_users?: number
          returning_users?: number
          reward_claimers?: number
          reward_claims?: number
          sessions?: number
          traders?: number
          trades?: number
        }
        Update: {
          computed_at?: string
          dau?: number
          day?: string
          events?: number
          new_users?: number
          returning_users?: number
          reward_claimers?: number
          reward_claims?: number
          sessions?: number
          traders?: number
          trades?: number
        }
        Relationships: []
      }
      ai_analysis_jobs: {
        Row: {
          asset_key: string
          asset_type: string
          completed_at: string | null
          created_at: string
          data_timestamp: string | null
          display_symbol: string | null
          error: string | null
          expiration_reason: string | null
          expires_at: string | null
          failed_at: string | null
          generated_at: string | null
          id: string
          market_session: string | null
          market_state: string | null
          notified_at: string | null
          progress: number
          result: Json | null
          started_at: string | null
          status: string
          symbol: string
          timeframe: string | null
          user_id: string
          volatility_snapshot: Json | null
        }
        ComputedFields: never
        Insert: {
          asset_key: string
          asset_type: string
          completed_at?: string | null
          created_at?: string
          data_timestamp?: string | null
          display_symbol?: string | null
          error?: string | null
          expiration_reason?: string | null
          expires_at?: string | null
          failed_at?: string | null
          generated_at?: string | null
          id?: string
          market_session?: string | null
          market_state?: string | null
          notified_at?: string | null
          progress?: number
          result?: Json | null
          started_at?: string | null
          status?: string
          symbol: string
          timeframe?: string | null
          user_id: string
          volatility_snapshot?: Json | null
        }
        Update: {
          asset_key?: string
          asset_type?: string
          completed_at?: string | null
          created_at?: string
          data_timestamp?: string | null
          display_symbol?: string | null
          error?: string | null
          expiration_reason?: string | null
          expires_at?: string | null
          failed_at?: string | null
          generated_at?: string | null
          id?: string
          market_session?: string | null
          market_state?: string | null
          notified_at?: string | null
          progress?: number
          result?: Json | null
          started_at?: string | null
          status?: string
          symbol?: string
          timeframe?: string | null
          user_id?: string
          volatility_snapshot?: Json | null
        }
        Relationships: []
      }
      ai_analysis_unlocks: {
        Row: {
          asset_key: string
          created_at: string
          credits_charged: number
          id: string
          job_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_key: string
          created_at?: string
          credits_charged?: number
          id?: string
          job_id: string
          user_id: string
        }
        Update: {
          asset_key?: string
          created_at?: string
          credits_charged?: number
          id?: string
          job_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_analysis_unlocks_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "ai_analysis_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_daily_quotas: {
        Row: {
          day: string
          requests: number
          tokens_used: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          requests?: number
          tokens_used?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          day?: string
          requests?: number
          tokens_used?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_insights_cache: {
        Row: {
          cache_key: string
          created_at: string
          expires_at: string
          id: string
          pair: string
          result: NonNullable<Json>
          timeframe: string
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          created_at?: string
          expires_at?: string
          id?: string
          pair: string
          result: NonNullable<Json>
          timeframe: string
        }
        Update: {
          cache_key?: string
          created_at?: string
          expires_at?: string
          id?: string
          pair?: string
          result?: NonNullable<Json>
          timeframe?: string
        }
        Relationships: []
      }
      ai_rate_limits: {
        Row: {
          id: number
          key: string
          request_at: string
          scope: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          key: string
          request_at?: string
          scope: string
        }
        Update: {
          id?: number
          key?: string
          request_at?: string
          scope?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          completion_tokens: number | null
          cost_estimate_usd: number | null
          country: string | null
          created_at: string
          credits_cost: number | null
          error: string | null
          fingerprint_hash: string | null
          function_name: string
          id: string
          ip_hash: string | null
          latency_ms: number | null
          metadata: NonNullable<Json>
          mode: string | null
          model: string | null
          prompt_tokens: number | null
          rate_limit_hit: boolean
          replayed: boolean
          request_id: string | null
          status: string
          total_tokens: number | null
          ua_hash: string | null
          upstream_status: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          completion_tokens?: number | null
          cost_estimate_usd?: number | null
          country?: string | null
          created_at?: string
          credits_cost?: number | null
          error?: string | null
          fingerprint_hash?: string | null
          function_name: string
          id?: string
          ip_hash?: string | null
          latency_ms?: number | null
          metadata?: NonNullable<Json>
          mode?: string | null
          model?: string | null
          prompt_tokens?: number | null
          rate_limit_hit?: boolean
          replayed?: boolean
          request_id?: string | null
          status?: string
          total_tokens?: number | null
          ua_hash?: string | null
          upstream_status?: number | null
          user_id?: string | null
        }
        Update: {
          completion_tokens?: number | null
          cost_estimate_usd?: number | null
          country?: string | null
          created_at?: string
          credits_cost?: number | null
          error?: string | null
          fingerprint_hash?: string | null
          function_name?: string
          id?: string
          ip_hash?: string | null
          latency_ms?: number | null
          metadata?: NonNullable<Json>
          mode?: string | null
          model?: string | null
          prompt_tokens?: number | null
          rate_limit_hit?: boolean
          replayed?: boolean
          request_id?: string | null
          status?: string
          total_tokens?: number | null
          ua_hash?: string | null
          upstream_status?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      analytics_events: {
        Row: {
          app_version: string | null
          created_at: string
          duration_ms: number | null
          event_name: string
          id: number
          occurred_at: string
          path: string | null
          platform: string | null
          properties: NonNullable<Json>
          referrer: string | null
          session_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          created_at?: string
          duration_ms?: number | null
          event_name: string
          id?: number
          occurred_at?: string
          path?: string | null
          platform?: string | null
          properties?: NonNullable<Json>
          referrer?: string | null
          session_id: string
          user_id?: string | null
        }
        Update: {
          app_version?: string | null
          created_at?: string
          duration_ms?: number | null
          event_name?: string
          id?: number
          occurred_at?: string
          path?: string | null
          platform?: string | null
          properties?: NonNullable<Json>
          referrer?: string | null
          session_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      api_settings: {
        Row: {
          category: string
          created_at: string
          description: string | null
          is_secret: boolean
          key: string
          updated_at: string
          updated_by: string | null
          value: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          description?: string | null
          is_secret?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
          value?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          description?: string | null
          is_secret?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: string | null
        }
        Relationships: []
      }
      app_releases: {
        Row: {
          activation_date: string
          active: boolean
          build_number: number
          created_at: string
          force_update: boolean
          id: string
          minimum_supported_build: number
          platform: string
          release_notes: string | null
          store_url: string | null
          update_type: string
          updated_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          activation_date?: string
          active?: boolean
          build_number: number
          created_at?: string
          force_update?: boolean
          id?: string
          minimum_supported_build?: number
          platform: string
          release_notes?: string | null
          store_url?: string | null
          update_type?: string
          updated_at?: string
          version: string
        }
        Update: {
          activation_date?: string
          active?: boolean
          build_number?: number
          created_at?: string
          force_update?: boolean
          id?: string
          minimum_supported_build?: number
          platform?: string
          release_notes?: string | null
          store_url?: string | null
          update_type?: string
          updated_at?: string
          version?: string
        }
        Relationships: []
      }
      app_update_events: {
        Row: {
          client_build: number | null
          client_version: string | null
          created_at: string
          event: string
          id: string
          latest_build: number | null
          metadata: Json | null
          platform: string | null
          update_type: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          client_build?: number | null
          client_version?: string | null
          created_at?: string
          event: string
          id?: string
          latest_build?: number | null
          metadata?: Json | null
          platform?: string | null
          update_type?: string | null
          user_id?: string | null
        }
        Update: {
          client_build?: number | null
          client_version?: string | null
          created_at?: string
          event?: string
          id?: string
          latest_build?: number | null
          metadata?: Json | null
          platform?: string | null
          update_type?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      apple_purchases: {
        Row: {
          created_at: string
          credits_added: number
          environment: string | null
          expires_at: string | null
          id: string
          original_transaction_id: string | null
          product_id: string
          product_type: string
          purchase_state: string
          purchase_time: string
          raw_response: NonNullable<Json>
          transaction_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credits_added?: number
          environment?: string | null
          expires_at?: string | null
          id?: string
          original_transaction_id?: string | null
          product_id: string
          product_type: string
          purchase_state?: string
          purchase_time?: string
          raw_response?: NonNullable<Json>
          transaction_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          credits_added?: number
          environment?: string | null
          expires_at?: string | null
          id?: string
          original_transaction_id?: string | null
          product_id?: string
          product_type?: string
          purchase_state?: string
          purchase_time?: string
          raw_response?: NonNullable<Json>
          transaction_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      apple_subscriptions: {
        Row: {
          auto_renew: boolean
          created_at: string
          environment: string | null
          expires_at: string | null
          id: string
          last_transaction_id: string | null
          original_transaction_id: string
          product_id: string
          raw_response: NonNullable<Json>
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_renew?: boolean
          created_at?: string
          environment?: string | null
          expires_at?: string | null
          id?: string
          last_transaction_id?: string | null
          original_transaction_id: string
          product_id: string
          raw_response?: NonNullable<Json>
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_renew?: boolean
          created_at?: string
          environment?: string | null
          expires_at?: string | null
          id?: string
          last_transaction_id?: string | null
          original_transaction_id?: string
          product_id?: string
          raw_response?: NonNullable<Json>
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      billing_provider_events: {
        Row: {
          attempt_count: number
          created_at: string
          event_type: string
          id: string
          last_error: string | null
          last_error_category: string | null
          next_retry_at: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          provider: string
          provider_event_id: string | null
          provider_payment_id: string | null
          provider_subscription_id: string | null
          received_at: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          created_at?: string
          event_type: string
          id?: string
          last_error?: string | null
          last_error_category?: string | null
          next_retry_at?: string | null
          payload: NonNullable<Json>
          processed_at?: string | null
          provider: string
          provider_event_id?: string | null
          provider_payment_id?: string | null
          provider_subscription_id?: string | null
          received_at?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          attempt_count?: number
          created_at?: string
          event_type?: string
          id?: string
          last_error?: string | null
          last_error_category?: string | null
          next_retry_at?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          provider?: string
          provider_event_id?: string | null
          provider_payment_id?: string | null
          provider_subscription_id?: string | null
          received_at?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      broadcast_notification_reads: {
        Row: {
          broadcast_id: string
          id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          broadcast_id: string
          id?: string
          read_at?: string
          user_id: string
        }
        Update: {
          broadcast_id?: string
          id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "broadcast_notification_reads_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "broadcast_notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_notifications: {
        Row: {
          body: string
          category: string
          created_at: string
          data: Json | null
          id: string
          published: boolean
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          category: string
          created_at?: string
          data?: Json | null
          id?: string
          published?: boolean
          title: string
        }
        Update: {
          body?: string
          category?: string
          created_at?: string
          data?: Json | null
          id?: string
          published?: boolean
          title?: string
        }
        Relationships: []
      }
      cash_reward_claims: {
        Row: {
          amount: number
          claimed_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          claimed_at?: string
          id?: string
          user_id: string
        }
        Update: {
          amount?: number
          claimed_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      contact_requests: {
        Row: {
          company: string | null
          created_at: string
          email: string
          id: string
          ip_hash: string | null
          message: string
          name: string
          request_type: string
          source: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          created_at?: string
          email: string
          id?: string
          ip_hash?: string | null
          message: string
          name: string
          request_type?: string
          source?: string | null
          user_agent?: string | null
        }
        Update: {
          company?: string | null
          created_at?: string
          email?: string
          id?: string
          ip_hash?: string | null
          message?: string
          name?: string
          request_type?: string
          source?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      country_pricing_map: {
        Row: {
          country_code: string
          country_name: string
          created_at: string
          currency_code: string
          currency_symbol: string
          tier_code: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country_code: string
          country_name: string
          created_at?: string
          currency_code: string
          currency_symbol: string
          tier_code: string
          updated_at?: string
        }
        Update: {
          country_code?: string
          country_name?: string
          created_at?: string
          currency_code?: string
          currency_symbol?: string
          tier_code?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "country_pricing_map_tier_code_fkey"
            columns: ["tier_code"]
            isOneToOne: false
            referencedRelation: "pricing_tiers"
            referencedColumns: ["code"]
          },
        ]
      }
      credit_ledger: {
        Row: {
          balance_after: number
          bucket: string
          created_at: string
          delta: number
          id: string
          idempotency_key: string
          kind: string
          metadata: NonNullable<Json>
          reference_id: string | null
          request_hash: string | null
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance_after: number
          bucket: string
          created_at?: string
          delta: number
          id?: string
          idempotency_key: string
          kind: string
          metadata?: NonNullable<Json>
          reference_id?: string | null
          request_hash?: string | null
          source: string
          user_id: string
        }
        Update: {
          balance_after?: number
          bucket?: string
          created_at?: string
          delta?: number
          id?: string
          idempotency_key?: string
          kind?: string
          metadata?: NonNullable<Json>
          reference_id?: string | null
          request_hash?: string | null
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      credit_reconciliation_failures: {
        Row: {
          balance_total: number
          detected_at: string
          diff: number
          id: string
          ledger_total: number
          metadata: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance_total: number
          detected_at?: string
          diff: number
          id?: string
          ledger_total: number
          metadata?: NonNullable<Json>
          user_id: string
        }
        Update: {
          balance_total?: number
          detected_at?: string
          diff?: number
          id?: string
          ledger_total?: number
          metadata?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      credit_refill_audit: {
        Row: {
          billing_cycle_end: string | null
          billing_cycle_start: string | null
          created_at: string
          id: number
          monthly_credits_after: number | null
          monthly_credits_before: number | null
          new_month_key: string
          plan: string | null
          previous_month_key: string | null
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle_end?: string | null
          billing_cycle_start?: string | null
          created_at?: string
          id?: number
          monthly_credits_after?: number | null
          monthly_credits_before?: number | null
          new_month_key: string
          plan?: string | null
          previous_month_key?: string | null
          reason: string
          user_id: string
        }
        Update: {
          billing_cycle_end?: string | null
          billing_cycle_start?: string | null
          created_at?: string
          id?: number
          monthly_credits_after?: number | null
          monthly_credits_before?: number | null
          new_month_key?: string
          plan?: string | null
          previous_month_key?: string | null
          reason?: string
          user_id?: string
        }
        Relationships: []
      }
      crypto_limit_orders: {
        Row: {
          account_price_inr: number
          bracket_group_id: string | null
          cancel_reason: string | null
          created_at: string
          display_currency: string
          expires_at: string
          fill_price_usd: number | null
          filled_at: string | null
          id: string
          limit_price_usd: number
          locked_amount: number
          margin_settings: NonNullable<Json>
          order_category: string
          pair: string
          parent_order_id: string | null
          quantity: number
          side: string
          status: string
          stop_loss_price_usd: number | null
          target_price_usd: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_price_inr: number
          bracket_group_id?: string | null
          cancel_reason?: string | null
          created_at?: string
          display_currency?: string
          expires_at: string
          fill_price_usd?: number | null
          filled_at?: string | null
          id?: string
          limit_price_usd: number
          locked_amount?: number
          margin_settings?: NonNullable<Json>
          order_category?: string
          pair: string
          parent_order_id?: string | null
          quantity: number
          side: string
          status?: string
          stop_loss_price_usd?: number | null
          target_price_usd?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          account_price_inr?: number
          bracket_group_id?: string | null
          cancel_reason?: string | null
          created_at?: string
          display_currency?: string
          expires_at?: string
          fill_price_usd?: number | null
          filled_at?: string | null
          id?: string
          limit_price_usd?: number
          locked_amount?: number
          margin_settings?: NonNullable<Json>
          order_category?: string
          pair?: string
          parent_order_id?: string | null
          quantity?: number
          side?: string
          status?: string
          stop_loss_price_usd?: number | null
          target_price_usd?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      crypto_pairs: {
        Row: {
          base_asset: string
          created_at: string
          is_active: boolean
          label: string
          quote_asset: string
          sort_order: number
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_asset: string
          created_at?: string
          is_active?: boolean
          label: string
          quote_asset?: string
          sort_order?: number
          symbol: string
          updated_at?: string
        }
        Update: {
          base_asset?: string
          created_at?: string
          is_active?: boolean
          label?: string
          quote_asset?: string
          sort_order?: number
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      custom_margin_audit: {
        Row: {
          actor_id: string | null
          created_at: string
          id: string
          new_settings: Json | null
          old_settings: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: string
          new_settings?: Json | null
          old_settings?: Json | null
          user_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: string
          new_settings?: Json | null
          old_settings?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      custom_margin_settings: {
        Row: {
          crypto_leverage: number
          fno_margin_pct: number | null
          pledge_charge: number
          stock_interest_pct: number
          stock_leverage: number
          unpledge_charge: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          crypto_leverage?: number
          fno_margin_pct?: number | null
          pledge_charge?: number
          stock_interest_pct?: number
          stock_leverage?: number
          unpledge_charge?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          crypto_leverage?: number
          fno_margin_pct?: number | null
          pledge_charge?: number
          stock_interest_pct?: number
          stock_leverage?: number
          unpledge_charge?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      daily_missions: {
        Row: {
          completed: boolean
          completed_at: string | null
          created_at: string
          description: string
          id: string
          mission_date: string
          mission_id: string
          progress: number
          target: number
          title: string
          user_id: string
          xp_reward: number
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          description: string
          id?: string
          mission_date?: string
          mission_id: string
          progress?: number
          target?: number
          title: string
          user_id: string
          xp_reward?: number
        }
        Update: {
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          description?: string
          id?: string
          mission_date?: string
          mission_id?: string
          progress?: number
          target?: number
          title?: string
          user_id?: string
          xp_reward?: number
        }
        Relationships: []
      }
      daily_xp_caps: {
        Row: {
          action_type: string
          cap_date: string
          count: number
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          cap_date?: string
          count?: number
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          action_type?: string
          cap_date?: string
          count?: number
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      device_tokens: {
        Row: {
          created_at: string
          device_info: Json | null
          id: string
          last_seen_at: string
          platform: string
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_info?: Json | null
          id?: string
          last_seen_at?: string
          platform: string
          token: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_info?: Json | null
          id?: string
          last_seen_at?: string
          platform?: string
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      email_dispatches: {
        Row: {
          attempts: number
          first_attempt_at: string
          idempotency_key: string
          last_error: string | null
          lease_until: string | null
          owner_token: string | null
          payload_hash: string
          provider_message_id: string | null
          recipient_email: string
          sent_at: string | null
          status: string
          template_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          first_attempt_at?: string
          idempotency_key: string
          last_error?: string | null
          lease_until?: string | null
          owner_token?: string | null
          payload_hash: string
          provider_message_id?: string | null
          recipient_email: string
          sent_at?: string | null
          status: string
          template_name: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          first_attempt_at?: string
          idempotency_key?: string
          last_error?: string | null
          lease_until?: string | null
          owner_token?: string | null
          payload_hash?: string
          provider_message_id?: string | null
          recipient_email?: string
          sent_at?: string | null
          status?: string
          template_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      executions: {
        Row: {
          created_at: string
          execution_id: string
          order_id: string
          price: number
          qty: number
          snapshot_json: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          execution_id: string
          order_id: string
          price: number
          qty: number
          snapshot_json?: Json | null
          user_id: string
        }
        Update: {
          created_at?: string
          execution_id?: string
          order_id?: string
          price?: number
          qty?: number
          snapshot_json?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "executions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "fno_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      experiment_assignments: {
        Row: {
          assigned_at: string
          experiment_id: string
          id: string
          user_id: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          experiment_id: string
          id?: string
          user_id: string
          variant_id: string
        }
        Update: {
          assigned_at?: string
          experiment_id?: string
          id?: string
          user_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "experiment_assignments_experiment_id_fkey"
            columns: ["experiment_id"]
            isOneToOne: false
            referencedRelation: "experiments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "experiment_assignments_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "experiment_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      experiment_events: {
        Row: {
          created_at: string
          event_type: string
          experiment_id: string
          id: string
          metadata: NonNullable<Json>
          metric_key: string | null
          user_id: string
          value: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type: string
          experiment_id: string
          id?: string
          metadata?: NonNullable<Json>
          metric_key?: string | null
          user_id: string
          value?: number
          variant_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          experiment_id?: string
          id?: string
          metadata?: NonNullable<Json>
          metric_key?: string | null
          user_id?: string
          value?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "experiment_events_experiment_id_fkey"
            columns: ["experiment_id"]
            isOneToOne: false
            referencedRelation: "experiments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "experiment_events_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "experiment_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      experiment_variants: {
        Row: {
          created_at: string
          experiment_id: string
          id: string
          is_control: boolean
          key: string
          name: string
          payload: NonNullable<Json>
          weight: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          experiment_id: string
          id?: string
          is_control?: boolean
          key: string
          name: string
          payload?: NonNullable<Json>
          weight?: number
        }
        Update: {
          created_at?: string
          experiment_id?: string
          id?: string
          is_control?: boolean
          key?: string
          name?: string
          payload?: NonNullable<Json>
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "experiment_variants_experiment_id_fkey"
            columns: ["experiment_id"]
            isOneToOne: false
            referencedRelation: "experiments"
            referencedColumns: ["id"]
          },
        ]
      }
      experiments: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          end_at: string | null
          hypothesis: string | null
          id: string
          key: string
          name: string
          primary_metric: string | null
          start_at: string | null
          status: string
          traffic_percentage: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_at?: string | null
          hypothesis?: string | null
          id?: string
          key: string
          name: string
          primary_metric?: string | null
          start_at?: string | null
          status?: string
          traffic_percentage?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_at?: string | null
          hypothesis?: string | null
          id?: string
          key?: string
          name?: string
          primary_metric?: string | null
          start_at?: string | null
          status?: string
          traffic_percentage?: number
          updated_at?: string
        }
        Relationships: []
      }
      feature_flags: {
        Row: {
          category: string
          created_at: string
          description: string | null
          enabled: boolean
          is_internal: boolean
          is_kill_switch: boolean
          key: string
          name: string
          rollout_percentage: number
          target_roles: string[]
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          description?: string | null
          enabled?: boolean
          is_internal?: boolean
          is_kill_switch?: boolean
          key: string
          name: string
          rollout_percentage?: number
          target_roles?: string[]
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Update: {
          category?: string
          created_at?: string
          description?: string | null
          enabled?: boolean
          is_internal?: boolean
          is_kill_switch?: boolean
          key?: string
          name?: string
          rollout_percentage?: number
          target_roles?: string[]
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      fno_ingestion_state: {
        Row: {
          attempts: number
          cache_key: string
          failures: number
          last_duration_ms: number | null
          last_error: string | null
          last_success_at: string | null
          lease_until: string | null
          next_attempt_at: string
          owner: string | null
          restricted: boolean
          updated_at: string
          upstream_requests: number
          writes: number
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          cache_key: string
          failures?: number
          last_duration_ms?: number | null
          last_error?: string | null
          last_success_at?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          owner?: string | null
          restricted?: boolean
          updated_at?: string
          upstream_requests?: number
          writes?: number
        }
        Update: {
          attempts?: number
          cache_key?: string
          failures?: number
          last_duration_ms?: number | null
          last_error?: string | null
          last_success_at?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          owner?: string | null
          restricted?: boolean
          updated_at?: string
          upstream_requests?: number
          writes?: number
        }
        Relationships: []
      }
      fno_instrument_specs: {
        Row: {
          contract_months: NonNullable<Json>
          effective_from: string | null
          exchange: string
          expiry_weekday: number
          fallback_iv: number
          is_active: boolean
          iv_factor: number
          kind: string
          lot_size: number
          name: string
          notes: string | null
          review_due: string | null
          sort_order: number
          source_retrieved_at: string | null
          source_url: string | null
          strike_step: number
          symbol: string
          tick_size: number
          underlying_yahoo: string
          updated_at: string
          updated_by: string | null
          weekly_expiry: boolean
        }
        ComputedFields: never
        Insert: {
          contract_months?: NonNullable<Json>
          effective_from?: string | null
          exchange?: string
          expiry_weekday: number
          fallback_iv?: number
          is_active?: boolean
          iv_factor?: number
          kind?: string
          lot_size: number
          name: string
          notes?: string | null
          review_due?: string | null
          sort_order?: number
          source_retrieved_at?: string | null
          source_url?: string | null
          strike_step: number
          symbol: string
          tick_size?: number
          underlying_yahoo: string
          updated_at?: string
          updated_by?: string | null
          weekly_expiry?: boolean
        }
        Update: {
          contract_months?: NonNullable<Json>
          effective_from?: string | null
          exchange?: string
          expiry_weekday?: number
          fallback_iv?: number
          is_active?: boolean
          iv_factor?: number
          kind?: string
          lot_size?: number
          name?: string
          notes?: string | null
          review_due?: string | null
          sort_order?: number
          source_retrieved_at?: string | null
          source_url?: string | null
          strike_step?: number
          symbol?: string
          tick_size?: number
          underlying_yahoo?: string
          updated_at?: string
          updated_by?: string | null
          weekly_expiry?: boolean
        }
        Relationships: []
      }
      fno_instruments: {
        Row: {
          category: string
          discovered_at: string
          enabled: boolean
          metadata: NonNullable<Json>
          name: string
          source: string
          symbol: string
        }
        ComputedFields: never
        Insert: {
          category: string
          discovered_at: string
          enabled?: boolean
          metadata?: NonNullable<Json>
          name: string
          source: string
          symbol: string
        }
        Update: {
          category?: string
          discovered_at?: string
          enabled?: boolean
          metadata?: NonNullable<Json>
          name?: string
          source?: string
          symbol?: string
        }
        Relationships: []
      }
      fno_latest_snapshots: {
        Row: {
          cache_key: string
          exchange_at: string
          fingerprint: string
          ingested_at: string
          kind: string
          payload: NonNullable<Json>
          permission_evidence: string
          release_at: string
          source: string
          symbol: string
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          exchange_at: string
          fingerprint: string
          ingested_at: string
          kind: string
          payload: NonNullable<Json>
          permission_evidence: string
          release_at: string
          source: string
          symbol: string
        }
        Update: {
          cache_key?: string
          exchange_at?: string
          fingerprint?: string
          ingested_at?: string
          kind?: string
          payload?: NonNullable<Json>
          permission_evidence?: string
          release_at?: string
          source?: string
          symbol?: string
        }
        Relationships: []
      }
      fno_order_events: {
        Row: {
          attempts: number
          claim_token: string | null
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          event: NonNullable<Json>
          event_key: string
          last_error: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claim_token?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          event: NonNullable<Json>
          event_key: string
          last_error?: string | null
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          claim_token?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          event?: NonNullable<Json>
          event_key?: string
          last_error?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      fno_order_worker_config: {
        Row: {
          callback_url: string | null
          cursor_user_id: string | null
          id: boolean
          lease_token: string | null
          lease_until: string | null
        }
        ComputedFields: never
        Insert: {
          callback_url?: string | null
          cursor_user_id?: string | null
          id?: boolean
          lease_token?: string | null
          lease_until?: string | null
        }
        Update: {
          callback_url?: string | null
          cursor_user_id?: string | null
          id?: boolean
          lease_token?: string | null
          lease_until?: string | null
        }
        Relationships: []
      }
      fno_orders: {
        Row: {
          amo_group_id: string | null
          amo_status: string | null
          avg_fill_price: number | null
          bracket_group_id: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          created_at: string
          executed_at: string | null
          executed_price: number | null
          expiry: string
          filled_qty: number
          id: string
          instrument: string
          is_amo: boolean
          kind: string
          limit_price: number | null
          locked_amount: number
          lot_size: number
          lots: number
          metadata: NonNullable<Json>
          option_type: string | null
          order_category: string
          parent_order_id: string | null
          parked_session: string | null
          position_id: string | null
          release_at: string | null
          remaining_qty: number | null
          side: string
          status: string
          stop_loss_price: number | null
          strike: number | null
          target_price: number | null
          time_in_force: string
          trading_day: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amo_group_id?: string | null
          amo_status?: string | null
          avg_fill_price?: number | null
          bracket_group_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          executed_at?: string | null
          executed_price?: number | null
          expiry: string
          filled_qty?: number
          id: string
          instrument: string
          is_amo?: boolean
          kind: string
          limit_price?: number | null
          locked_amount?: number
          lot_size: number
          lots: number
          metadata?: NonNullable<Json>
          option_type?: string | null
          order_category: string
          parent_order_id?: string | null
          parked_session?: string | null
          position_id?: string | null
          release_at?: string | null
          remaining_qty?: number | null
          side: string
          status?: string
          stop_loss_price?: number | null
          strike?: number | null
          target_price?: number | null
          time_in_force?: string
          trading_day: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amo_group_id?: string | null
          amo_status?: string | null
          avg_fill_price?: number | null
          bracket_group_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          executed_at?: string | null
          executed_price?: number | null
          expiry?: string
          filled_qty?: number
          id?: string
          instrument?: string
          is_amo?: boolean
          kind?: string
          limit_price?: number | null
          locked_amount?: number
          lot_size?: number
          lots?: number
          metadata?: NonNullable<Json>
          option_type?: string | null
          order_category?: string
          parent_order_id?: string | null
          parked_session?: string | null
          position_id?: string | null
          release_at?: string | null
          remaining_qty?: number | null
          side?: string
          status?: string
          stop_loss_price?: number | null
          strike?: number | null
          target_price?: number | null
          time_in_force?: string
          trading_day?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      fno_paper_accounts: {
        Row: {
          created_at: string
          initial_cash: number
          state: NonNullable<Json>
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          initial_cash: number
          state: NonNullable<Json>
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          created_at?: string
          initial_cash?: number
          state?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      fno_snapshot_history: {
        Row: {
          cache_key: string
          exchange_at: string
          expires_at: string
          fingerprint: string
          ingested_at: string
          payload: NonNullable<Json>
          permission_evidence: string
          release_at: string
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          exchange_at: string
          expires_at: string
          fingerprint: string
          ingested_at: string
          payload: NonNullable<Json>
          permission_evidence: string
          release_at: string
        }
        Update: {
          cache_key?: string
          exchange_at?: string
          expires_at?: string
          fingerprint?: string
          ingested_at?: string
          payload?: NonNullable<Json>
          permission_evidence?: string
          release_at?: string
        }
        Relationships: []
      }
      google_play_purchases: {
        Row: {
          acknowledged: boolean
          consumed: boolean
          consumed_at: string | null
          created_at: string
          environment: string
          expires_at: string | null
          finalized_at: string | null
          id: string
          is_test: boolean
          order_id: string | null
          paid_amount: number | null
          platform: string
          product_id: string
          product_type: string
          purchase_state: string
          purchase_token: string
          purchase_type: string
          quantity: number
          raw_provider_response: Json | null
          raw_response: NonNullable<Json>
          updated_at: string
          user_id: string
          verified_at: string | null
          verified_server_side: boolean
        }
        ComputedFields: never
        Insert: {
          acknowledged?: boolean
          consumed?: boolean
          consumed_at?: string | null
          created_at?: string
          environment?: string
          expires_at?: string | null
          finalized_at?: string | null
          id?: string
          is_test?: boolean
          order_id?: string | null
          paid_amount?: number | null
          platform?: string
          product_id: string
          product_type: string
          purchase_state?: string
          purchase_token: string
          purchase_type?: string
          quantity?: number
          raw_provider_response?: Json | null
          raw_response?: NonNullable<Json>
          updated_at?: string
          user_id: string
          verified_at?: string | null
          verified_server_side?: boolean
        }
        Update: {
          acknowledged?: boolean
          consumed?: boolean
          consumed_at?: string | null
          created_at?: string
          environment?: string
          expires_at?: string | null
          finalized_at?: string | null
          id?: string
          is_test?: boolean
          order_id?: string | null
          paid_amount?: number | null
          platform?: string
          product_id?: string
          product_type?: string
          purchase_state?: string
          purchase_token?: string
          purchase_type?: string
          quantity?: number
          raw_provider_response?: Json | null
          raw_response?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          verified_at?: string | null
          verified_server_side?: boolean
        }
        Relationships: []
      }
      gtt_orders: {
        Row: {
          created_at: string
          expires_at: string
          expiry: string
          group_id: string
          gtt_type: Database["public"]["Enums"]["gtt_type"]
          id: string
          instrument: string
          kind: string
          last_reason: string | null
          limit_price: number | null
          lot_size: number
          lots: number
          option_type: string | null
          order_type: string
          side: string
          status: Database["public"]["Enums"]["gtt_status"]
          strike: number | null
          trigger_dir: Database["public"]["Enums"]["gtt_dir"]
          trigger_price: number
          triggered_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          expiry: string
          group_id: string
          gtt_type: Database["public"]["Enums"]["gtt_type"]
          id?: string
          instrument: string
          kind: string
          last_reason?: string | null
          limit_price?: number | null
          lot_size: number
          lots: number
          option_type?: string | null
          order_type: string
          side: string
          status?: Database["public"]["Enums"]["gtt_status"]
          strike?: number | null
          trigger_dir: Database["public"]["Enums"]["gtt_dir"]
          trigger_price: number
          triggered_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          expiry?: string
          group_id?: string
          gtt_type?: Database["public"]["Enums"]["gtt_type"]
          id?: string
          instrument?: string
          kind?: string
          last_reason?: string | null
          limit_price?: number | null
          lot_size?: number
          lots?: number
          option_type?: string | null
          order_type?: string
          side?: string
          status?: Database["public"]["Enums"]["gtt_status"]
          strike?: number | null
          trigger_dir?: Database["public"]["Enums"]["gtt_dir"]
          trigger_price?: number
          triggered_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      idempotency_keys: {
        Row: {
          completed_at: string | null
          created_at: string
          expires_at: string
          http_status: number | null
          key: string
          request_hash: string | null
          response: Json | null
          scope: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          http_status?: number | null
          key: string
          request_hash?: string | null
          response?: Json | null
          scope: string
          status?: string
          user_id?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          http_status?: number | null
          key?: string
          request_hash?: string | null
          response?: Json | null
          scope?: string
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      invalid_stock_fundamentals: {
        Row: {
          attempted_symbols: string[]
          created_at: string
          detected_at: string
          id: string
          last_checked_at: string
          last_error: string | null
          missing_fields: string[]
          retry_count: number
          status: string
          stock_name: string | null
          symbol: string
          updated_at: string
          yahoo_symbol: string | null
        }
        ComputedFields: never
        Insert: {
          attempted_symbols?: string[]
          created_at?: string
          detected_at?: string
          id?: string
          last_checked_at?: string
          last_error?: string | null
          missing_fields?: string[]
          retry_count?: number
          status?: string
          stock_name?: string | null
          symbol: string
          updated_at?: string
          yahoo_symbol?: string | null
        }
        Update: {
          attempted_symbols?: string[]
          created_at?: string
          detected_at?: string
          id?: string
          last_checked_at?: string
          last_error?: string | null
          missing_fields?: string[]
          retry_count?: number
          status?: string
          stock_name?: string | null
          symbol?: string
          updated_at?: string
          yahoo_symbol?: string | null
        }
        Relationships: []
      }
      journal_tags: {
        Row: {
          name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          name: string
          user_id: string
        }
        Update: {
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      limit_orders: {
        Row: {
          allow_market_fallback: boolean
          avg_fill_price: number | null
          bracket_group_id: string | null
          cancelled_at: string | null
          cost_basis_inr: number | null
          created_at: string
          executed_at: string | null
          executed_price: number | null
          expires_at: string | null
          filled_quantity: number
          fx_rate_at_placement: number | null
          id: string
          last_status_reason: string | null
          limit_price: number
          locked_amount: number
          margin_settings: NonNullable<Json>
          metadata: NonNullable<Json>
          order_category: string
          order_kind: string
          order_type: string
          parent_order_id: string | null
          price_currency: string
          quantity: number
          remaining_quantity: number | null
          side: string
          sip_holding_id: string | null
          status: string
          stock_name: string
          stop_loss_price: number | null
          symbol: string
          target_price: number | null
          time_in_force: string
          timeout_at: string | null
          updated_at: string
          user_id: string
          yahoo_symbol: string | null
        }
        ComputedFields: never
        Insert: {
          allow_market_fallback?: boolean
          avg_fill_price?: number | null
          bracket_group_id?: string | null
          cancelled_at?: string | null
          cost_basis_inr?: number | null
          created_at?: string
          executed_at?: string | null
          executed_price?: number | null
          expires_at?: string | null
          filled_quantity?: number
          fx_rate_at_placement?: number | null
          id?: string
          last_status_reason?: string | null
          limit_price: number
          locked_amount: number
          margin_settings?: NonNullable<Json>
          metadata?: NonNullable<Json>
          order_category?: string
          order_kind?: string
          order_type?: string
          parent_order_id?: string | null
          price_currency?: string
          quantity: number
          remaining_quantity?: number | null
          side?: string
          sip_holding_id?: string | null
          status?: string
          stock_name: string
          stop_loss_price?: number | null
          symbol: string
          target_price?: number | null
          time_in_force?: string
          timeout_at?: string | null
          updated_at?: string
          user_id: string
          yahoo_symbol?: string | null
        }
        Update: {
          allow_market_fallback?: boolean
          avg_fill_price?: number | null
          bracket_group_id?: string | null
          cancelled_at?: string | null
          cost_basis_inr?: number | null
          created_at?: string
          executed_at?: string | null
          executed_price?: number | null
          expires_at?: string | null
          filled_quantity?: number
          fx_rate_at_placement?: number | null
          id?: string
          last_status_reason?: string | null
          limit_price?: number
          locked_amount?: number
          margin_settings?: NonNullable<Json>
          metadata?: NonNullable<Json>
          order_category?: string
          order_kind?: string
          order_type?: string
          parent_order_id?: string | null
          price_currency?: string
          quantity?: number
          remaining_quantity?: number | null
          side?: string
          sip_holding_id?: string | null
          status?: string
          stock_name?: string
          stop_loss_price?: number | null
          symbol?: string
          target_price?: number | null
          time_in_force?: string
          timeout_at?: string | null
          updated_at?: string
          user_id?: string
          yahoo_symbol?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "limit_orders_sip_holding_id_fkey"
            columns: ["sip_holding_id"]
            isOneToOne: false
            referencedRelation: "sip_holdings"
            referencedColumns: ["id"]
          },
        ]
      }
      market_breadth_leases: {
        Row: {
          last_attempt_at: string | null
          lease_until: string
          market: string
          owner: string | null
        }
        ComputedFields: never
        Insert: {
          last_attempt_at?: string | null
          lease_until?: string
          market: string
          owner?: string | null
        }
        Update: {
          last_attempt_at?: string | null
          lease_until?: string
          market?: string
          owner?: string | null
        }
        Relationships: []
      }
      market_breadth_snapshots: {
        Row: {
          advancers: number
          bucket_at: string
          cumulative_ad: number
          decliners: number
          details: NonNullable<Json>
          expected: number
          ingested_at: string
          market: string
          missing: number
          net: number
          session_date: string
          source_at: string | null
          source_to: string | null
          unchanged: number
        }
        ComputedFields: never
        Insert: {
          advancers: number
          bucket_at: string
          cumulative_ad?: number
          decliners: number
          details?: NonNullable<Json>
          expected: number
          ingested_at?: string
          market: string
          missing: number
          net: number
          session_date: string
          source_at?: string | null
          source_to?: string | null
          unchanged: number
        }
        Update: {
          advancers?: number
          bucket_at?: string
          cumulative_ad?: number
          decliners?: number
          details?: NonNullable<Json>
          expected?: number
          ingested_at?: string
          market?: string
          missing?: number
          net?: number
          session_date?: string
          source_at?: string | null
          source_to?: string | null
          unchanged?: number
        }
        Relationships: []
      }
      news_config: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      news_sources: {
        Row: {
          created_at: string
          default_category: string
          enabled: boolean
          feed_url: string
          id: string
          max_items_per_run: number
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_category?: string
          enabled?: boolean
          feed_url: string
          id?: string
          max_items_per_run?: number
          name: string
        }
        Update: {
          created_at?: string
          default_category?: string
          enabled?: boolean
          feed_url?: string
          id?: string
          max_items_per_run?: number
          name?: string
        }
        Relationships: []
      }
      news_stories: {
        Row: {
          attempts: number
          canonical_url: string
          category: string
          content_hash: string
          created_at: string
          expires_at: string
          freshness_class: string
          id: string
          image_credit: string | null
          image_license: string | null
          image_url: string | null
          last_error: string | null
          next_attempt_at: string
          original_excerpt: string | null
          original_title: string
          published_at: string
          related_symbols: string[]
          source_id: string | null
          source_name: string
          source_url: string
          status: string
          summary: string | null
          title: string | null
          title_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          canonical_url: string
          category?: string
          content_hash: string
          created_at?: string
          expires_at: string
          freshness_class?: string
          id?: string
          image_credit?: string | null
          image_license?: string | null
          image_url?: string | null
          last_error?: string | null
          next_attempt_at?: string
          original_excerpt?: string | null
          original_title: string
          published_at: string
          related_symbols?: string[]
          source_id?: string | null
          source_name: string
          source_url: string
          status?: string
          summary?: string | null
          title?: string | null
          title_hash: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          canonical_url?: string
          category?: string
          content_hash?: string
          created_at?: string
          expires_at?: string
          freshness_class?: string
          id?: string
          image_credit?: string | null
          image_license?: string | null
          image_url?: string | null
          last_error?: string | null
          next_attempt_at?: string
          original_excerpt?: string | null
          original_title?: string
          published_at?: string
          related_symbols?: string[]
          source_id?: string | null
          source_name?: string
          source_url?: string
          status?: string
          summary?: string | null
          title?: string | null
          title_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "news_stories_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "news_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_job_checkpoints: {
        Row: {
          cursor_at: string | null
          job: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cursor_at?: string | null
          job: string
          updated_at?: string
        }
        Update: {
          cursor_at?: string | null
          job?: string
          updated_at?: string
        }
        Relationships: []
      }
      notification_job_meta: {
        Row: {
          category: string
          created_at: string
          description: string | null
          job_name: string
          label: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          description?: string | null
          job_name: string
          label: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          description?: string | null
          job_name?: string
          label?: string
          updated_at?: string
        }
        Relationships: []
      }
      notification_job_runs: {
        Row: {
          completed_at: string | null
          details: Json | null
          devices_found: number
          error: string | null
          failed: number
          id: string
          job: string
          notifications_queued: number
          recipients_found: number
          records_examined: number
          records_processed: number
          sent: number
          started_at: string
          status: string
          suppressed: number
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          details?: Json | null
          devices_found?: number
          error?: string | null
          failed?: number
          id?: string
          job: string
          notifications_queued?: number
          recipients_found?: number
          records_examined?: number
          records_processed?: number
          sent?: number
          started_at?: string
          status?: string
          suppressed?: number
        }
        Update: {
          completed_at?: string | null
          details?: Json | null
          devices_found?: number
          error?: string | null
          failed?: number
          id?: string
          job?: string
          notifications_queued?: number
          recipients_found?: number
          records_examined?: number
          records_processed?: number
          sent?: number
          started_at?: string
          status?: string
          suppressed?: number
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          ai_insights: boolean
          announcements: boolean
          breaking_news: boolean
          created_at: string
          daily_cap: number
          daily_summary: boolean
          education: boolean
          id: string
          limit_filled: boolean
          major_price_moves: boolean
          market_close: boolean
          market_insights: boolean
          market_open: boolean
          market_schedule_preferences: NonNullable<Json>
          notification_schedules: NonNullable<Json>
          notifications_enabled: boolean
          portfolio_updates: boolean
          price_alerts: boolean
          quiet_hours_end: number
          quiet_hours_start: number
          selected_notification_markets: string[]
          sip_updates: boolean
          stop_loss_hit: boolean
          take_profit_hit: boolean
          top_gainers_frequency: string
          top_losers_frequency: string
          updated_at: string
          user_id: string
          user_timezone: string
          watchlist_alerts: boolean
        }
        ComputedFields: never
        Insert: {
          ai_insights?: boolean
          announcements?: boolean
          breaking_news?: boolean
          created_at?: string
          daily_cap?: number
          daily_summary?: boolean
          education?: boolean
          id?: string
          limit_filled?: boolean
          major_price_moves?: boolean
          market_close?: boolean
          market_insights?: boolean
          market_open?: boolean
          market_schedule_preferences?: NonNullable<Json>
          notification_schedules?: NonNullable<Json>
          notifications_enabled?: boolean
          portfolio_updates?: boolean
          price_alerts?: boolean
          quiet_hours_end?: number
          quiet_hours_start?: number
          selected_notification_markets?: string[]
          sip_updates?: boolean
          stop_loss_hit?: boolean
          take_profit_hit?: boolean
          top_gainers_frequency?: string
          top_losers_frequency?: string
          updated_at?: string
          user_id: string
          user_timezone?: string
          watchlist_alerts?: boolean
        }
        Update: {
          ai_insights?: boolean
          announcements?: boolean
          breaking_news?: boolean
          created_at?: string
          daily_cap?: number
          daily_summary?: boolean
          education?: boolean
          id?: string
          limit_filled?: boolean
          major_price_moves?: boolean
          market_close?: boolean
          market_insights?: boolean
          market_open?: boolean
          market_schedule_preferences?: NonNullable<Json>
          notification_schedules?: NonNullable<Json>
          notifications_enabled?: boolean
          portfolio_updates?: boolean
          price_alerts?: boolean
          quiet_hours_end?: number
          quiet_hours_start?: number
          selected_notification_markets?: string[]
          sip_updates?: boolean
          stop_loss_hit?: boolean
          take_profit_hit?: boolean
          top_gainers_frequency?: string
          top_losers_frequency?: string
          updated_at?: string
          user_id?: string
          user_timezone?: string
          watchlist_alerts?: boolean
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          category: string
          created_at: string
          data: Json | null
          id: string
          read: boolean
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          category: string
          created_at?: string
          data?: Json | null
          id?: string
          read?: boolean
          title: string
          user_id: string
        }
        Update: {
          body?: string
          category?: string
          created_at?: string
          data?: Json | null
          id?: string
          read?: boolean
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      order_execution_events: {
        Row: {
          created_at: string
          current_price: number | null
          error: string | null
          id: string
          limit_price: number | null
          market_open: boolean | null
          metadata: NonNullable<Json>
          order_category: string | null
          order_id: string | null
          rpc_name: string | null
          rpc_result: Json | null
          run_id: string | null
          side: string | null
          stage: string
          symbol: string | null
          trigger_result: string | null
          user_id: string | null
          yahoo_symbol: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_price?: number | null
          error?: string | null
          id?: string
          limit_price?: number | null
          market_open?: boolean | null
          metadata?: NonNullable<Json>
          order_category?: string | null
          order_id?: string | null
          rpc_name?: string | null
          rpc_result?: Json | null
          run_id?: string | null
          side?: string | null
          stage: string
          symbol?: string | null
          trigger_result?: string | null
          user_id?: string | null
          yahoo_symbol?: string | null
        }
        Update: {
          created_at?: string
          current_price?: number | null
          error?: string | null
          id?: string
          limit_price?: number | null
          market_open?: boolean | null
          metadata?: NonNullable<Json>
          order_category?: string | null
          order_id?: string | null
          rpc_name?: string | null
          rpc_result?: Json | null
          run_id?: string | null
          side?: string | null
          stage?: string
          symbol?: string | null
          trigger_result?: string | null
          user_id?: string | null
          yahoo_symbol?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_execution_events_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "order_execution_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      order_execution_runs: {
        Row: {
          error: string | null
          error_count: number
          failed_count: number
          filled_count: number
          finished_at: string | null
          force: boolean
          id: string
          indian_market_open: boolean
          metadata: NonNullable<Json>
          pending_count: number
          skipped_count: number
          source: string
          started_at: string
          status: string
          triggered_count: number
          us_market_open: boolean
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          error_count?: number
          failed_count?: number
          filled_count?: number
          finished_at?: string | null
          force?: boolean
          id?: string
          indian_market_open?: boolean
          metadata?: NonNullable<Json>
          pending_count?: number
          skipped_count?: number
          source?: string
          started_at?: string
          status?: string
          triggered_count?: number
          us_market_open?: boolean
        }
        Update: {
          error?: string | null
          error_count?: number
          failed_count?: number
          filled_count?: number
          finished_at?: string | null
          force?: boolean
          id?: string
          indian_market_open?: boolean
          metadata?: NonNullable<Json>
          pending_count?: number
          skipped_count?: number
          source?: string
          started_at?: string
          status?: string
          triggered_count?: number
          us_market_open?: boolean
        }
        Relationships: []
      }
      orphan_play_purchases: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          currency_code: string | null
          estimated_amount: number | null
          expiry_time: string | null
          first_seen_at: string
          id: string
          last_seen_at: string
          notification_type: number | null
          order_id: string | null
          play_state: string | null
          product_id: string
          product_type: string
          purchase_time: string | null
          purchase_token: string
          raw: NonNullable<Json>
          region_code: string | null
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          currency_code?: string | null
          estimated_amount?: number | null
          expiry_time?: string | null
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          notification_type?: number | null
          order_id?: string | null
          play_state?: string | null
          product_id: string
          product_type?: string
          purchase_time?: string | null
          purchase_token: string
          raw?: NonNullable<Json>
          region_code?: string | null
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          currency_code?: string | null
          estimated_amount?: number | null
          expiry_time?: string | null
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          notification_type?: number | null
          order_id?: string | null
          play_state?: string | null
          product_id?: string
          product_type?: string
          purchase_time?: string | null
          purchase_token?: string
          raw?: NonNullable<Json>
          region_code?: string | null
        }
        Relationships: []
      }
      paper_fno_trades: {
        Row: {
          charges: number
          closed_at: string
          created_at: string
          exit_prices: NonNullable<Json>
          expiry: string
          id: string
          instrument: string
          legs: NonNullable<Json>
          opened_at: string | null
          position_id: string
          realized: number
          reason: string
          settle_spot: number | null
          strategy_name: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          charges?: number
          closed_at: string
          created_at?: string
          exit_prices: NonNullable<Json>
          expiry: string
          id?: string
          instrument: string
          legs: NonNullable<Json>
          opened_at?: string | null
          position_id: string
          realized: number
          reason: string
          settle_spot?: number | null
          strategy_name?: string | null
          user_id: string
        }
        Update: {
          charges?: number
          closed_at?: string
          created_at?: string
          exit_prices?: NonNullable<Json>
          expiry?: string
          id?: string
          instrument?: string
          legs?: NonNullable<Json>
          opened_at?: string | null
          position_id?: string
          realized?: number
          reason?: string
          settle_spot?: number | null
          strategy_name?: string | null
          user_id?: string
        }
        Relationships: []
      }
      paper_positions: {
        Row: {
          borrowed_notional: number
          collateral: number
          created_at: string
          currency: string
          current_price: number
          entry_price: number
          id: string
          margin_settings: NonNullable<Json>
          market: string
          quantity: number
          side: string
          symbol: string
          total_buy_charges: number
          unpledge_remaining: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          borrowed_notional?: number
          collateral?: number
          created_at?: string
          currency?: string
          current_price?: number
          entry_price: number
          id?: string
          margin_settings?: NonNullable<Json>
          market?: string
          quantity: number
          side?: string
          symbol: string
          total_buy_charges?: number
          unpledge_remaining?: number
          user_id: string
        }
        Update: {
          borrowed_notional?: number
          collateral?: number
          created_at?: string
          currency?: string
          current_price?: number
          entry_price?: number
          id?: string
          margin_settings?: NonNullable<Json>
          market?: string
          quantity?: number
          side?: string
          symbol?: string
          total_buy_charges?: number
          unpledge_remaining?: number
          user_id?: string
        }
        Relationships: []
      }
      paper_trades: {
        Row: {
          charges: number
          charges_breakdown: NonNullable<Json>
          created_at: string
          currency: string
          id: string
          market: string
          mode: string
          net_amount: number | null
          pnl: number | null
          price: number
          quantity: number
          realized_pnl: number | null
          side: string
          symbol: string
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          charges?: number
          charges_breakdown?: NonNullable<Json>
          created_at?: string
          currency?: string
          id?: string
          market?: string
          mode?: string
          net_amount?: number | null
          pnl?: number | null
          price: number
          quantity: number
          realized_pnl?: number | null
          side: string
          symbol: string
          total: number
          user_id: string
        }
        Update: {
          charges?: number
          charges_breakdown?: NonNullable<Json>
          created_at?: string
          currency?: string
          id?: string
          market?: string
          mode?: string
          net_amount?: number | null
          pnl?: number | null
          price?: number
          quantity?: number
          realized_pnl?: number | null
          side?: string
          symbol?: string
          total?: number
          user_id?: string
        }
        Relationships: []
      }
      pending_push_notifications: {
        Row: {
          attempts: number
          body: string
          created_at: string
          data: NonNullable<Json>
          id: string
          last_error: string | null
          max_attempts: number
          next_retry_at: string
          title: string
          token_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          last_error?: string | null
          max_attempts?: number
          next_retry_at?: string
          title: string
          token_id: string
        }
        Update: {
          attempts?: number
          body?: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          last_error?: string | null
          max_attempts?: number
          next_retry_at?: string
          title?: string
          token_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pending_push_notifications_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "device_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_prices: {
        Row: {
          active: boolean
          amount: number
          billing_period: string
          country_code: string
          created_at: string
          currency_code: string
          id: string
          plan_code: string
          play_product_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          amount: number
          billing_period: string
          country_code: string
          created_at?: string
          currency_code: string
          id?: string
          plan_code: string
          play_product_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          amount?: number
          billing_period?: string
          country_code?: string
          created_at?: string
          currency_code?: string
          id?: string
          plan_code?: string
          play_product_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_prices_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "country_pricing_map"
            referencedColumns: ["country_code"]
          },
        ]
      }
      play_renewal_revenue: {
        Row: {
          amount: number
          created_at: string
          currency: string
          date_source: string
          environment: string
          id: string
          is_test: boolean
          order_id: string
          product_id: string
          provider_evidence: NonNullable<Json>
          purchase_time: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          currency: string
          date_source?: string
          environment: string
          id?: string
          is_test?: boolean
          order_id: string
          product_id: string
          provider_evidence: NonNullable<Json>
          purchase_time: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          date_source?: string
          environment?: string
          id?: string
          is_test?: boolean
          order_id?: string
          product_id?: string
          provider_evidence?: NonNullable<Json>
          purchase_time?: string
          user_id?: string
        }
        Relationships: []
      }
      portfolio_balance: {
        Row: {
          balance: number
          currency: string
          id: string
          initial_balance: number
          locked_balance: number
          market: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          currency?: string
          id?: string
          initial_balance?: number
          locked_balance?: number
          market: string
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          currency?: string
          id?: string
          initial_balance?: number
          locked_balance?: number
          market?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pricing_country_audit: {
        Row: {
          account_country: string | null
          billing_country: string | null
          created_at: string
          id: string
          ip_country: string | null
          mismatch: boolean
          notes: Json | null
          payment_country: string | null
          resolved_country: string | null
          resolved_tier: string | null
          source: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_country?: string | null
          billing_country?: string | null
          created_at?: string
          id?: string
          ip_country?: string | null
          mismatch?: boolean
          notes?: Json | null
          payment_country?: string | null
          resolved_country?: string | null
          resolved_tier?: string | null
          source?: string | null
          user_id?: string | null
        }
        Update: {
          account_country?: string | null
          billing_country?: string | null
          created_at?: string
          id?: string
          ip_country?: string | null
          mismatch?: boolean
          notes?: Json | null
          payment_country?: string | null
          resolved_country?: string | null
          resolved_tier?: string | null
          source?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      pricing_tiers: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          name: string
          rank: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
          rank: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          rank?: number
          updated_at?: string
        }
        Relationships: []
      }
      processed_executions: {
        Row: {
          created_at: string
          execution_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          execution_id: string
        }
        Update: {
          created_at?: string
          execution_id?: string
        }
        Relationships: []
      }
      profile_onboarding_audit: {
        Row: {
          account_country: string | null
          after_completed: boolean | null
          after_values: Json | null
          before_completed: boolean | null
          before_values: Json | null
          created_at: string
          db_role: string
          db_user: string
          id: number
          op: string
          transition: string
          user_id: string
          user_region: string | null
          validation_result: string
        }
        ComputedFields: never
        Insert: {
          account_country?: string | null
          after_completed?: boolean | null
          after_values?: Json | null
          before_completed?: boolean | null
          before_values?: Json | null
          created_at?: string
          db_role?: string
          db_user?: string
          id?: number
          op: string
          transition: string
          user_id: string
          user_region?: string | null
          validation_result: string
        }
        Update: {
          account_country?: string | null
          after_completed?: boolean | null
          after_values?: Json | null
          before_completed?: boolean | null
          before_values?: Json | null
          created_at?: string
          db_role?: string
          db_user?: string
          id?: number
          op?: string
          transition?: string
          user_id?: string
          user_region?: string | null
          validation_result?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          account_country: string | null
          account_country_locked_at: string | null
          achievement_profit_last_recalc: string | null
          age: number | null
          avatar_preset: string | null
          billing_country: string | null
          chart_ui_prefs: NonNullable<Json>
          contact_number: string | null
          country: string | null
          created_at: string
          current_achievement_profit: number
          display_currency: string
          email: string | null
          full_name: string | null
          gender: string | null
          highest_achievement_profit: number
          id: string
          last_ip_country: string | null
          minimal_personal_data_setup: boolean
          notification_markets: string[]
          notification_timezone: string
          onboarding_completed: boolean
          onboarding_completed_at: string | null
          preferred_language: string
          region_chosen_at: string | null
          theme_preference: string
          user_region: string
        }
        ComputedFields: never
        Insert: {
          account_country?: string | null
          account_country_locked_at?: string | null
          achievement_profit_last_recalc?: string | null
          age?: number | null
          avatar_preset?: string | null
          billing_country?: string | null
          chart_ui_prefs?: NonNullable<Json>
          contact_number?: string | null
          country?: string | null
          created_at?: string
          current_achievement_profit?: number
          display_currency?: string
          email?: string | null
          full_name?: string | null
          gender?: string | null
          highest_achievement_profit?: number
          id: string
          last_ip_country?: string | null
          minimal_personal_data_setup?: boolean
          notification_markets?: string[]
          notification_timezone?: string
          onboarding_completed?: boolean
          onboarding_completed_at?: string | null
          preferred_language?: string
          region_chosen_at?: string | null
          theme_preference?: string
          user_region?: string
        }
        Update: {
          account_country?: string | null
          account_country_locked_at?: string | null
          achievement_profit_last_recalc?: string | null
          age?: number | null
          avatar_preset?: string | null
          billing_country?: string | null
          chart_ui_prefs?: NonNullable<Json>
          contact_number?: string | null
          country?: string | null
          created_at?: string
          current_achievement_profit?: number
          display_currency?: string
          email?: string | null
          full_name?: string | null
          gender?: string | null
          highest_achievement_profit?: number
          id?: string
          last_ip_country?: string | null
          minimal_personal_data_setup?: boolean
          notification_markets?: string[]
          notification_timezone?: string
          onboarding_completed?: boolean
          onboarding_completed_at?: string | null
          preferred_language?: string
          region_chosen_at?: string | null
          theme_preference?: string
          user_region?: string
        }
        Relationships: []
      }
      promo_campaigns: {
        Row: {
          badge: string | null
          body: string
          created_at: string
          created_by: string | null
          cta_label: string | null
          cta_url: string | null
          enabled: boolean
          ends_at: string | null
          id: string
          image_url: string | null
          priority: number
          starts_at: string | null
          target_mode: string
          target_plan: string
          target_plans: string[]
          target_region: string
          target_user_ids: string[]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          badge?: string | null
          body: string
          created_at?: string
          created_by?: string | null
          cta_label?: string | null
          cta_url?: string | null
          enabled?: boolean
          ends_at?: string | null
          id?: string
          image_url?: string | null
          priority?: number
          starts_at?: string | null
          target_mode?: string
          target_plan?: string
          target_plans?: string[]
          target_region?: string
          target_user_ids?: string[]
          title: string
          updated_at?: string
        }
        Update: {
          badge?: string | null
          body?: string
          created_at?: string
          created_by?: string | null
          cta_label?: string | null
          cta_url?: string | null
          enabled?: boolean
          ends_at?: string | null
          id?: string
          image_url?: string | null
          priority?: number
          starts_at?: string | null
          target_mode?: string
          target_plan?: string
          target_plans?: string[]
          target_region?: string
          target_user_ids?: string[]
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      promo_popups: {
        Row: {
          active: boolean
          audience: string
          body: string | null
          created_at: string
          created_by: string | null
          cta_text: string
          cta_url: string
          ends_at: string | null
          frequency: string
          id: string
          image_url: string | null
          n_opens: number
          priority: number
          starts_at: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          audience?: string
          body?: string | null
          created_at?: string
          created_by?: string | null
          cta_text?: string
          cta_url: string
          ends_at?: string | null
          frequency?: string
          id?: string
          image_url?: string | null
          n_opens?: number
          priority?: number
          starts_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          audience?: string
          body?: string | null
          created_at?: string
          created_by?: string | null
          cta_text?: string
          cta_url?: string
          ends_at?: string | null
          frequency?: string
          id?: string
          image_url?: string | null
          n_opens?: number
          priority?: number
          starts_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      purchase_fraud_log: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          id: string
          product_id: string | null
          purchase_token: string | null
          reason: string
          severity: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          product_id?: string | null
          purchase_token?: string | null
          reason: string
          severity?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          product_id?: string | null
          purchase_token?: string | null
          reason?: string
          severity?: string
          user_id?: string | null
        }
        Relationships: []
      }
      purchase_testers: {
        Row: {
          added_by: string | null
          created_at: string
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          note?: string | null
          user_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      purchases: {
        Row: {
          amount: number | null
          created_at: string
          environment: string
          expiry_time: string | null
          id: string
          is_test: boolean
          order_id: string | null
          paid_amount: number | null
          platform: string | null
          product_id: string
          purchase_time: string
          purchase_token: string
          purchase_type: string
          quantity: number
          raw_provider_response: Json | null
          raw_response: NonNullable<Json>
          status: string
          type: string
          updated_at: string
          user_id: string
          verified_server_side: boolean
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          environment?: string
          expiry_time?: string | null
          id?: string
          is_test?: boolean
          order_id?: string | null
          paid_amount?: number | null
          platform?: string | null
          product_id: string
          purchase_time: string
          purchase_token: string
          purchase_type?: string
          quantity?: number
          raw_provider_response?: Json | null
          raw_response?: NonNullable<Json>
          status?: string
          type: string
          updated_at?: string
          user_id: string
          verified_server_side?: boolean
        }
        Update: {
          amount?: number | null
          created_at?: string
          environment?: string
          expiry_time?: string | null
          id?: string
          is_test?: boolean
          order_id?: string | null
          paid_amount?: number | null
          platform?: string | null
          product_id?: string
          purchase_time?: string
          purchase_token?: string
          purchase_type?: string
          quantity?: number
          raw_provider_response?: Json | null
          raw_response?: NonNullable<Json>
          status?: string
          type?: string
          updated_at?: string
          user_id?: string
          verified_server_side?: boolean
        }
        Relationships: []
      }
      push_alerts: {
        Row: {
          alert_key: string
          attempts: number
          category: string | null
          claim_token: string | null
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          last_error: string | null
          stats: Json | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_key: string
          attempts?: number
          category?: string | null
          claim_token?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          last_error?: string | null
          stats?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          alert_key?: string
          attempts?: number
          category?: string | null
          claim_token?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          last_error?: string | null
          stats?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      push_deliveries: {
        Row: {
          alert_key: string
          attempt_count: number
          created_at: string
          device_id: string
          id: string
          last_error: string | null
          provider_message_id: string | null
          sent_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_key: string
          attempt_count?: number
          created_at?: string
          device_id: string
          id?: string
          last_error?: string | null
          provider_message_id?: string | null
          sent_at?: string | null
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          alert_key?: string
          attempt_count?: number
          created_at?: string
          device_id?: string
          id?: string
          last_error?: string | null
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_deliveries_alert_key_fkey"
            columns: ["alert_key"]
            isOneToOne: false
            referencedRelation: "push_alerts"
            referencedColumns: ["alert_key"]
          },
        ]
      }
      replay_datasets: {
        Row: {
          available_after: string
          bar_count: number | null
          created_at: string
          id: string
          interval_seconds: number | null
          min_plan: string
          payload: NonNullable<Json>
          permission_evidence: string
          source: string
          trading_date: string
          underlying: string | null
          validated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          available_after: string
          bar_count?: number | null
          created_at?: string
          id: string
          interval_seconds?: number | null
          min_plan?: string
          payload: NonNullable<Json>
          permission_evidence: string
          source: string
          trading_date: string
          underlying?: string | null
          validated_at: string
          version?: number
        }
        Update: {
          available_after?: string
          bar_count?: number | null
          created_at?: string
          id?: string
          interval_seconds?: number | null
          min_plan?: string
          payload?: NonNullable<Json>
          permission_evidence?: string
          source?: string
          trading_date?: string
          underlying?: string | null
          validated_at?: string
          version?: number
        }
        Relationships: []
      }
      replay_sessions: {
        Row: {
          contract_id: string
          created_at: string
          cursor: number
          dataset_id: string
          id: string
          initial_cash: number
          speed: number
          state: NonNullable<Json>
          timeframe: number
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          contract_id: string
          created_at?: string
          cursor?: number
          dataset_id: string
          id?: string
          initial_cash: number
          speed?: number
          state: NonNullable<Json>
          timeframe?: number
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          contract_id?: string
          created_at?: string
          cursor?: number
          dataset_id?: string
          id?: string
          initial_cash?: number
          speed?: number
          state?: NonNullable<Json>
          timeframe?: number
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "replay_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          created_at: string
          permission: string
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          permission: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          created_at?: string
          permission?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      seo_pages: {
        Row: {
          changefreq: string
          created_at: string
          description: string
          id: string
          indexable: boolean
          kind: string
          last_generated_at: string | null
          metadata: NonNullable<Json>
          priority: number
          slug: string
          symbol: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          changefreq?: string
          created_at?: string
          description: string
          id?: string
          indexable?: boolean
          kind: string
          last_generated_at?: string | null
          metadata?: NonNullable<Json>
          priority?: number
          slug: string
          symbol?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          changefreq?: string
          created_at?: string
          description?: string
          id?: string
          indexable?: boolean
          kind?: string
          last_generated_at?: string | null
          metadata?: NonNullable<Json>
          priority?: number
          slug?: string
          symbol?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      sip_holdings: {
        Row: {
          asset_type: string
          avg_price: number
          id: string
          symbol: string
          total_invested: number
          total_qty: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_type?: string
          avg_price?: number
          id?: string
          symbol: string
          total_invested?: number
          total_qty?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          asset_type?: string
          avg_price?: number
          id?: string
          symbol?: string
          total_invested?: number
          total_qty?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sip_plans: {
        Row: {
          asset_type: string
          created_at: string
          id: string
          last_execution_at: string | null
          last_execution_status: string | null
          monthly_budget: number
          next_run_at: string | null
          next_target_date: string | null
          original_sip_day: number | null
          remaining_budget: number
          risk_level: string
          sip_type: string
          start_date: string
          status: string
          strategy: string | null
          symbol: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_type?: string
          created_at?: string
          id?: string
          last_execution_at?: string | null
          last_execution_status?: string | null
          monthly_budget?: number
          next_run_at?: string | null
          next_target_date?: string | null
          original_sip_day?: number | null
          remaining_budget?: number
          risk_level?: string
          sip_type?: string
          start_date?: string
          status?: string
          strategy?: string | null
          symbol: string
          updated_at?: string
          user_id: string
        }
        Update: {
          asset_type?: string
          created_at?: string
          id?: string
          last_execution_at?: string | null
          last_execution_status?: string | null
          monthly_budget?: number
          next_run_at?: string | null
          next_target_date?: string | null
          original_sip_day?: number | null
          remaining_budget?: number
          risk_level?: string
          sip_type?: string
          start_date?: string
          status?: string
          strategy?: string | null
          symbol?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sip_sell_orders: {
        Row: {
          asset_type: string
          cancelled_at: string | null
          created_at: string
          fill_price: number | null
          filled_at: string | null
          holding_id: string
          id: string
          last_attempt_at: string | null
          last_error: string | null
          limit_price: number
          quantity: number
          status: string
          symbol: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_type: string
          cancelled_at?: string | null
          created_at?: string
          fill_price?: number | null
          filled_at?: string | null
          holding_id: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          limit_price: number
          quantity: number
          status?: string
          symbol: string
          updated_at?: string
          user_id: string
        }
        Update: {
          asset_type?: string
          cancelled_at?: string | null
          created_at?: string
          fill_price?: number | null
          filled_at?: string | null
          holding_id?: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          limit_price?: number
          quantity?: number
          status?: string
          symbol?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sip_transactions: {
        Row: {
          action: string
          executed_at: string
          execution_key: string | null
          id: string
          metadata: NonNullable<Json>
          price: number
          quantity: number
          reason: string | null
          sip_id: string
          status: string
          symbol: string
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action?: string
          executed_at?: string
          execution_key?: string | null
          id?: string
          metadata?: NonNullable<Json>
          price: number
          quantity?: number
          reason?: string | null
          sip_id: string
          status?: string
          symbol: string
          total?: number
          user_id: string
        }
        Update: {
          action?: string
          executed_at?: string
          execution_key?: string | null
          id?: string
          metadata?: NonNullable<Json>
          price?: number
          quantity?: number
          reason?: string | null
          sip_id?: string
          status?: string
          symbol?: string
          total?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sip_transactions_sip_id_fkey"
            columns: ["sip_id"]
            isOneToOne: false
            referencedRelation: "sip_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_logo_domains: {
        Row: {
          company_name: string | null
          created_at: string
          domain: string
          id: string
          last_resolved_at: string
          logo_source_url: string | null
          source: string
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          created_at?: string
          domain: string
          id?: string
          last_resolved_at?: string
          logo_source_url?: string | null
          source?: string
          symbol: string
          updated_at?: string
        }
        Update: {
          company_name?: string | null
          created_at?: string
          domain?: string
          id?: string
          last_resolved_at?: string
          logo_source_url?: string | null
          source?: string
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      stock_logo_fetch_logs: {
        Row: {
          attempt_count: number
          company_name: string | null
          created_at: string
          domain: string | null
          failure_reason: string | null
          id: string
          metadata: NonNullable<Json>
          source_used: string
          status: string
          symbol: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          company_name?: string | null
          created_at?: string
          domain?: string | null
          failure_reason?: string | null
          id?: string
          metadata?: NonNullable<Json>
          source_used: string
          status: string
          symbol: string
        }
        Update: {
          attempt_count?: number
          company_name?: string | null
          created_at?: string
          domain?: string | null
          failure_reason?: string | null
          id?: string
          metadata?: NonNullable<Json>
          source_used?: string
          status?: string
          symbol?: string
        }
        Relationships: []
      }
      stock_quotes_cache: {
        Row: {
          cache_key: string
          created_at: string
          expires_at: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          created_at?: string
          expires_at: string
          payload: NonNullable<Json>
        }
        Update: {
          cache_key?: string
          created_at?: string
          expires_at?: string
          payload?: NonNullable<Json>
        }
        Relationships: []
      }
      strategy_definitions: {
        Row: {
          created_at: string
          definition: NonNullable<Json>
          description: string
          id: string
          is_public: boolean
          market: string
          name: string
          preset_id: string | null
          preset_version: number | null
          source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          definition: NonNullable<Json>
          description?: string
          id?: string
          is_public?: boolean
          market?: string
          name: string
          preset_id?: string | null
          preset_version?: number | null
          source?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          definition?: NonNullable<Json>
          description?: string
          id?: string
          is_public?: boolean
          market?: string
          name?: string
          preset_id?: string | null
          preset_version?: number | null
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      tool_closed_trades: {
        Row: {
          closed_at: string
          currency: string
          details: NonNullable<Json>
          entry_price: number | null
          exit_price: number | null
          initial_risk: number | null
          journal_key: string
          market: string
          opened_at: string | null
          quantity: number | null
          realized_pnl: number
          source_trade_id: string
          symbol: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at: string
          currency?: string
          details?: NonNullable<Json>
          entry_price?: number | null
          exit_price?: number | null
          initial_risk?: number | null
          journal_key: string
          market: string
          opened_at?: string | null
          quantity?: number | null
          realized_pnl: number
          source_trade_id: string
          symbol: string
          user_id: string
        }
        Update: {
          closed_at?: string
          currency?: string
          details?: NonNullable<Json>
          entry_price?: number | null
          exit_price?: number | null
          initial_risk?: number | null
          journal_key?: string
          market?: string
          opened_at?: string | null
          quantity?: number | null
          realized_pnl?: number
          source_trade_id?: string
          symbol?: string
          user_id?: string
        }
        Relationships: []
      }
      trade_journals: {
        Row: {
          ai_review: Json | null
          created_at: string
          journal_key: string
          journal_key_type: string
          note: string
          parent_trade_id: string | null
          pattern_data_id: string | null
          pattern_id: string | null
          reflection: string
          reviewed_at: string | null
          screenshot_path: string | null
          setup_label: string
          tags: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_review?: Json | null
          created_at?: string
          journal_key: string
          journal_key_type: string
          note?: string
          parent_trade_id?: string | null
          pattern_data_id?: string | null
          pattern_id?: string | null
          reflection?: string
          reviewed_at?: string | null
          screenshot_path?: string | null
          setup_label?: string
          tags?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_review?: Json | null
          created_at?: string
          journal_key?: string
          journal_key_type?: string
          note?: string
          parent_trade_id?: string | null
          pattern_data_id?: string | null
          pattern_id?: string | null
          reflection?: string
          reviewed_at?: string | null
          screenshot_path?: string | null
          setup_label?: string
          tags?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      trading_holidays: {
        Row: {
          created_at: string
          exchange: string
          holiday_date: string
          is_full_day: boolean
          name: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exchange: string
          holiday_date: string
          is_full_day?: boolean
          name: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          exchange?: string
          holiday_date?: string
          is_full_day?: boolean
          name?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      user_achievements: {
        Row: {
          achievement_id: string
          id: string
          unlocked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          achievement_id: string
          id?: string
          unlocked_at?: string
          user_id: string
        }
        Update: {
          achievement_id?: string
          id?: string
          unlocked_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_bans: {
        Row: {
          auth_lockout_at: string | null
          auto_banned: boolean
          ban_source: string
          banned_at: string
          banned_by: string | null
          detection_signals: NonNullable<Json>
          expires_at: string | null
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_lockout_at?: string | null
          auto_banned?: boolean
          ban_source?: string
          banned_at?: string
          banned_by?: string | null
          detection_signals?: NonNullable<Json>
          expires_at?: string | null
          reason?: string | null
          user_id: string
        }
        Update: {
          auth_lockout_at?: string | null
          auto_banned?: boolean
          ban_source?: string
          banned_at?: string
          banned_by?: string | null
          detection_signals?: NonNullable<Json>
          expires_at?: string | null
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_credit_balances: {
        Row: {
          bonus_credits: number
          bonus_expires_at: string | null
          daily_credit_date: string | null
          daily_credits: number
          id: string
          monthly_credits: number
          monthly_period_key: string | null
          topup_credits: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bonus_credits?: number
          bonus_expires_at?: string | null
          daily_credit_date?: string | null
          daily_credits?: number
          id?: string
          monthly_credits?: number
          monthly_period_key?: string | null
          topup_credits?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          bonus_credits?: number
          bonus_expires_at?: string | null
          daily_credit_date?: string | null
          daily_credits?: number
          id?: string
          monthly_credits?: number
          monthly_period_key?: string | null
          topup_credits?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_credits: {
        Row: {
          credits: number
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          credits?: number
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          credits?: number
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_daily_missions_state: {
        Row: {
          completed_at: string | null
          mission_date: string
          mission_id: string
          progress: number
          target: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          mission_date: string
          mission_id: string
          progress?: number
          target?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          mission_date?: string
          mission_id?: string
          progress?: number
          target?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_entitlements: {
        Row: {
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          id: string
          last_credit_allocation_period: string | null
          plan: string
          product_id: string | null
          purchase_token: string | null
          source: string
          status: string
          trial_ends_at: string | null
          trial_reminder_sent_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          last_credit_allocation_period?: string | null
          plan?: string
          product_id?: string | null
          purchase_token?: string | null
          source?: string
          status?: string
          trial_ends_at?: string | null
          trial_reminder_sent_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          last_credit_allocation_period?: string | null
          plan?: string
          product_id?: string | null
          purchase_token?: string | null
          source?: string
          status?: string
          trial_ends_at?: string | null
          trial_reminder_sent_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_ip_log: {
        Row: {
          country: string | null
          first_seen: string
          hit_count: number
          ip_hash: string
          last_seen: string
          ua_hash: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          first_seen?: string
          hit_count?: number
          ip_hash: string
          last_seen?: string
          ua_hash?: string | null
          user_id: string
        }
        Update: {
          country?: string | null
          first_seen?: string
          hit_count?: number
          ip_hash?: string
          last_seen?: string
          ua_hash?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_levels: {
        Row: {
          created_at: string
          id: string
          level: number
          tag: string
          updated_at: string
          user_id: string
          xp: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          level?: number
          tag?: string
          updated_at?: string
          user_id: string
          xp?: number
        }
        Update: {
          created_at?: string
          id?: string
          level?: number
          tag?: string
          updated_at?: string
          user_id?: string
          xp?: number
        }
        Relationships: []
      }
      user_milestones: {
        Row: {
          achieved_at: string
          id: string
          milestone_key: string
          user_id: string
          value_inr: number
        }
        ComputedFields: never
        Insert: {
          achieved_at?: string
          id?: string
          milestone_key: string
          user_id: string
          value_inr?: number
        }
        Update: {
          achieved_at?: string
          id?: string
          milestone_key?: string
          user_id?: string
          value_inr?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          granted_at: string
          granted_by: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_signup_platform: {
        Row: {
          first_seen_at: string
          platform: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          first_seen_at?: string
          platform: string
          user_id: string
        }
        Update: {
          first_seen_at?: string
          platform?: string
          user_id?: string
        }
        Relationships: []
      }
      user_streaks: {
        Row: {
          current_streak: number
          id: string
          last_login_date: string
          longest_streak: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          current_streak?: number
          id?: string
          last_login_date?: string
          longest_streak?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          current_streak?: number
          id?: string
          last_login_date?: string
          longest_streak?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_subscriptions: {
        Row: {
          billing_cycle_end: string | null
          billing_cycle_start: string | null
          bonus_credits: number
          bonus_credits_expiry: string | null
          created_at: string
          daily_backtest_count: number
          daily_credits: number
          daily_credits_reset_at: string
          daily_credits_used: number
          daily_insight_count: number
          daily_reward_streak: number
          daily_us_insight_count: number
          environment: string
          id: string
          is_test: boolean
          last_daily_claim: string | null
          monthly_credits: number
          monthly_credits_used: number
          plan: string
          platform: string | null
          purchased_credits: number
          razorpay_customer_id: string | null
          razorpay_subscription_id: string | null
          razorpay_subscription_status: string | null
          subscription_cancel_at_cycle_end: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle_end?: string | null
          billing_cycle_start?: string | null
          bonus_credits?: number
          bonus_credits_expiry?: string | null
          created_at?: string
          daily_backtest_count?: number
          daily_credits?: number
          daily_credits_reset_at?: string
          daily_credits_used?: number
          daily_insight_count?: number
          daily_reward_streak?: number
          daily_us_insight_count?: number
          environment?: string
          id?: string
          is_test?: boolean
          last_daily_claim?: string | null
          monthly_credits?: number
          monthly_credits_used?: number
          plan?: string
          platform?: string | null
          purchased_credits?: number
          razorpay_customer_id?: string | null
          razorpay_subscription_id?: string | null
          razorpay_subscription_status?: string | null
          subscription_cancel_at_cycle_end?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          billing_cycle_end?: string | null
          billing_cycle_start?: string | null
          bonus_credits?: number
          bonus_credits_expiry?: string | null
          created_at?: string
          daily_backtest_count?: number
          daily_credits?: number
          daily_credits_reset_at?: string
          daily_credits_used?: number
          daily_insight_count?: number
          daily_reward_streak?: number
          daily_us_insight_count?: number
          environment?: string
          id?: string
          is_test?: boolean
          last_daily_claim?: string | null
          monthly_credits?: number
          monthly_credits_used?: number
          plan?: string
          platform?: string | null
          purchased_credits?: number
          razorpay_customer_id?: string | null
          razorpay_subscription_id?: string | null
          razorpay_subscription_status?: string | null
          subscription_cancel_at_cycle_end?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_tracking_counters: {
        Row: {
          key: string
          updated_at: string
          user_id: string
          value: number
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          user_id: string
          value?: number
        }
        Update: {
          key?: string
          updated_at?: string
          user_id?: string
          value?: number
        }
        Relationships: []
      }
      user_update_dismissals: {
        Row: {
          build_number: number
          dismissed_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          build_number: number
          dismissed_at?: string
          id?: string
          user_id: string
        }
        Update: {
          build_number?: number
          dismissed_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      user_watchlist: {
        Row: {
          added_at: string
          id: string
          sort_order: number
          symbol: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          id?: string
          sort_order?: number
          symbol: string
          user_id: string
        }
        Update: {
          added_at?: string
          id?: string
          sort_order?: number
          symbol?: string
          user_id?: string
        }
        Relationships: []
      }
      watchlist_stocks: {
        Row: {
          company_domain: string | null
          created_at: string
          dividend_yield: number | null
          eps: number | null
          fundamentals_checked_at: string | null
          fundamentals_source_symbol: string | null
          fundamentals_status: string
          id: string
          is_active: boolean
          logo_checked_at: string | null
          logo_path: string | null
          logo_source: string | null
          logo_source_url: string | null
          logo_status: string
          logo_url: string | null
          market_cap: number | null
          name: string
          pe_ratio: number | null
          revenue: number | null
          search_keywords: string[]
          stock_type: string
          symbol: string
          yahoo_symbol: string
        }
        ComputedFields: never
        Insert: {
          company_domain?: string | null
          created_at?: string
          dividend_yield?: number | null
          eps?: number | null
          fundamentals_checked_at?: string | null
          fundamentals_source_symbol?: string | null
          fundamentals_status?: string
          id?: string
          is_active?: boolean
          logo_checked_at?: string | null
          logo_path?: string | null
          logo_source?: string | null
          logo_source_url?: string | null
          logo_status?: string
          logo_url?: string | null
          market_cap?: number | null
          name: string
          pe_ratio?: number | null
          revenue?: number | null
          search_keywords?: string[]
          stock_type?: string
          symbol: string
          yahoo_symbol: string
        }
        Update: {
          company_domain?: string | null
          created_at?: string
          dividend_yield?: number | null
          eps?: number | null
          fundamentals_checked_at?: string | null
          fundamentals_source_symbol?: string | null
          fundamentals_status?: string
          id?: string
          is_active?: boolean
          logo_checked_at?: string | null
          logo_path?: string | null
          logo_source?: string | null
          logo_source_url?: string | null
          logo_status?: string
          logo_url?: string | null
          market_cap?: number | null
          name?: string
          pe_ratio?: number | null
          revenue?: number | null
          search_keywords?: string[]
          stock_type?: string
          symbol?: string
          yahoo_symbol?: string
        }
        Relationships: []
      }
    }
    Views: {
      production_purchases: {
        Row: {
          amount: number | null
          created_at: string | null
          environment: string | null
          expiry_time: string | null
          id: string | null
          is_test: boolean | null
          order_id: string | null
          paid_amount: number | null
          platform: string | null
          product_id: string | null
          purchase_time: string | null
          purchase_token: string | null
          purchase_type: string | null
          quantity: number | null
          raw_provider_response: Json | null
          raw_response: Json | null
          status: string | null
          type: string | null
          updated_at: string | null
          user_id: string | null
          verified_server_side: boolean | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string | null
          environment?: string | null
          expiry_time?: string | null
          id?: string | null
          is_test?: boolean | null
          order_id?: string | null
          paid_amount?: number | null
          platform?: string | null
          product_id?: string | null
          purchase_time?: string | null
          purchase_token?: string | null
          purchase_type?: string | null
          quantity?: number | null
          raw_provider_response?: Json | null
          raw_response?: Json | null
          status?: string | null
          type?: string | null
          updated_at?: string | null
          user_id?: string | null
          verified_server_side?: boolean | null
        }
        Update: {
          amount?: number | null
          created_at?: string | null
          environment?: string | null
          expiry_time?: string | null
          id?: string | null
          is_test?: boolean | null
          order_id?: string | null
          paid_amount?: number | null
          platform?: string | null
          product_id?: string | null
          purchase_time?: string | null
          purchase_token?: string | null
          purchase_type?: string | null
          quantity?: number | null
          raw_provider_response?: Json | null
          raw_response?: Json | null
          status?: string | null
          type?: string | null
          updated_at?: string | null
          user_id?: string | null
          verified_server_side?: boolean | null
        }
        Relationships: []
      }
      sandbox_purchases: {
        Row: {
          amount: number | null
          created_at: string | null
          environment: string | null
          expiry_time: string | null
          id: string | null
          is_test: boolean | null
          order_id: string | null
          paid_amount: number | null
          platform: string | null
          product_id: string | null
          purchase_time: string | null
          purchase_token: string | null
          purchase_type: string | null
          quantity: number | null
          raw_provider_response: Json | null
          raw_response: Json | null
          status: string | null
          type: string | null
          updated_at: string | null
          user_id: string | null
          verified_server_side: boolean | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string | null
          environment?: string | null
          expiry_time?: string | null
          id?: string | null
          is_test?: boolean | null
          order_id?: string | null
          paid_amount?: number | null
          platform?: string | null
          product_id?: string | null
          purchase_time?: string | null
          purchase_token?: string | null
          purchase_type?: string | null
          quantity?: number | null
          raw_provider_response?: Json | null
          raw_response?: Json | null
          status?: string | null
          type?: string | null
          updated_at?: string | null
          user_id?: string | null
          verified_server_side?: boolean | null
        }
        Update: {
          amount?: number | null
          created_at?: string | null
          environment?: string | null
          expiry_time?: string | null
          id?: string | null
          is_test?: boolean | null
          order_id?: string | null
          paid_amount?: number | null
          platform?: string | null
          product_id?: string | null
          purchase_time?: string | null
          purchase_token?: string | null
          purchase_type?: string | null
          quantity?: number | null
          raw_provider_response?: Json | null
          raw_response?: Json | null
          status?: string | null
          type?: string | null
          updated_at?: string | null
          user_id?: string | null
          verified_server_side?: boolean | null
        }
        Relationships: []
      }
    }
    Functions: {
      _uuid_advisory_key: { Args: { _id: string }; Returns: number }
      admin_active_users_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_add_bonus_cash: {
        Args: {
          _amount: number
          _market: string
          _note?: string
          _user_id: string
        }
        Returns: Json
      }
      admin_ai_usage_summary: { Args: { _days?: number }; Returns: Json }
      admin_analytics_kpis: { Args: { p_days?: number }; Returns: Json }
      admin_assign_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: Json
      }
      admin_ban_info: { Args: { _user_id: string }; Returns: Json }
      admin_ban_user: {
        Args: { _expires_at?: string; _reason?: string; _user_id: string }
        Returns: Json
      }
      admin_cancel_deletion_request: {
        Args: { _reason?: string; _request_id: string }
        Returns: boolean
      }
      admin_credits_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_daily_stats_series: { Args: { p_days?: number }; Returns: Json }
      admin_delete_experiment: { Args: { _id: string }; Returns: undefined }
      admin_experiment_results: { Args: { _id: string }; Returns: Json }
      admin_force_unlock_achievement: {
        Args: { _achievement_id: string; _user_id: string }
        Returns: undefined
      }
      admin_grant_credits: {
        Args: { _amount: number; _reason?: string; _user_id: string }
        Returns: Json
      }
      admin_list_abuse_reports: {
        Args: { _limit?: number; _status?: string }
        Returns: {
          category: string
          context: Json
          created_at: string
          id: string
          reason: string
          reporter_email: string
          reporter_id: string
          resolution_notes: string
          resolved_at: string
          status: string
          target_email: string
          target_user_id: string
        }[]
      }
      admin_list_audit_logs: {
        Args: {
          _action?: string
          _actor?: string
          _limit?: number
          _offset?: number
        }
        Returns: Json
      }
      admin_list_bans: {
        Args: { _limit?: number }
        Returns: {
          banned_at: string
          banned_by: string
          banned_by_email: string
          email: string
          expires_at: string
          reason: string
          user_id: string
        }[]
      }
      admin_list_broadcasts: {
        Args: { _limit?: number }
        Returns: {
          body: string
          category: string
          created_at: string
          data: Json
          id: string
          read_count: number
          title: string
        }[]
      }
      admin_list_deletion_requests: {
        Args: { _status?: string }
        Returns: {
          cancelled_at: string
          completed_at: string
          days_remaining: number
          display_name: string
          email: string
          id: string
          platform: string
          reason: string
          requested_at: string
          scheduled_purge_at: string
          status: string
          user_id: string
        }[]
      }
      admin_list_experiments: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_list_notification_jobs: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: boolean
          category: string
          command: string
          description: string
          jobid: number
          jobname: string
          label: string
          managed: boolean
          schedule: string
        }[]
      }
      admin_list_user_regions: {
        Args: {
          _limit?: number
          _offset?: number
          _region?: string
          _search?: string
        }
        Returns: Json
      }
      admin_list_user_roles: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"][]
      }
      admin_list_users: {
        Args: { _limit?: number; _offset?: number; _search?: string }
        Returns: Json
      }
      admin_orphan_revenue: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_plan_breakdown: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_product_revenue_amount: {
        Args: { _product_id: string }
        Returns: number
      }
      admin_promo_audience_estimate: {
        Args: { _plans: string[]; _user_ids: string[] }
        Returns: Json
      }
      admin_recent_ai_usage: {
        Args: { _function?: string; _limit?: number }
        Returns: {
          created_at: string
          credits_cost: number
          error: string
          function_name: string
          id: string
          latency_ms: number
          mode: string
          model: string
          status: string
          total_tokens: number
          user_email: string
          user_id: string
        }[]
      }
      admin_recent_purchases:
        | { Args: { _limit?: number }; Returns: Json }
        | {
            Args: { _filter?: string; _include_test?: boolean; _limit?: number }
            Returns: Json
          }
      admin_reset_achievement: {
        Args: { _achievement_id: string; _user_id: string }
        Returns: undefined
      }
      admin_reset_portfolio: { Args: { _user_id: string }; Returns: Json }
      admin_resolve_abuse_report:
        | { Args: { _id: string; _notes?: string }; Returns: Json }
        | {
            Args: { _id: string; _notes?: string; _status: string }
            Returns: undefined
          }
      admin_revenue_order_key: {
        Args: { _order_id: string; _purchase_token: string }
        Returns: string
      }
      admin_revenue_summary:
        | { Args: Record<PropertyKey, never>; Returns: Json }
        | { Args: { _include_test: boolean }; Returns: Json }
      admin_revoke_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: Json
      }
      admin_send_broadcast: {
        Args: {
          _body: string
          _category?: string
          _data?: Json
          _title: string
        }
        Returns: Json
      }
      admin_set_credits: {
        Args: {
          _bonus: number
          _daily: number
          _monthly: number
          _purchased: number
          _user_id: string
        }
        Returns: Json
      }
      admin_set_experiment_status: {
        Args: { _id: string; _status: string }
        Returns: undefined
      }
      admin_set_plan:
        | { Args: { _plan: string; _user_id: string }; Returns: Json }
        | {
            Args: { _duration_days?: number; _plan: string; _user_id: string }
            Returns: Json
          }
      admin_set_tester: {
        Args: { _is_tester: boolean; _note?: string; _user_id: string }
        Returns: Json
      }
      admin_statistics_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_top_credit_users: { Args: { _limit?: number }; Returns: Json }
      admin_trading_leaderboards: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_unban_user: { Args: { _user_id: string }; Returns: Json }
      admin_update_notification_job: {
        Args: { p_active?: boolean; p_jobname: string; p_schedule?: string }
        Returns: Json
      }
      admin_upsert_experiment: { Args: { _payload: Json }; Returns: Json }
      admin_user_detail: { Args: { _user_id: string }; Returns: Json }
      admin_user_region_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      ai_analysis_complete_job: {
        Args: {
          _data_timestamp?: string
          _expiration_reason?: string
          _expires_at?: string
          _job_id: string
          _market_session?: string
          _market_state?: string
          _notify?: boolean
          _result: Json
          _volatility_snapshot?: Json
        }
        Returns: {
          asset_key: string
          asset_type: string
          completed_at: string | null
          created_at: string
          data_timestamp: string | null
          display_symbol: string | null
          error: string | null
          expiration_reason: string | null
          expires_at: string | null
          failed_at: string | null
          generated_at: string | null
          id: string
          market_session: string | null
          market_state: string | null
          notified_at: string | null
          progress: number
          result: Json | null
          started_at: string | null
          status: string
          symbol: string
          timeframe: string | null
          user_id: string
          volatility_snapshot: Json | null
        }
        SetofOptions: {
          from: "*"
          to: "ai_analysis_jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_analysis_entitle: {
        Args: {
          _cost?: number
          _job: Omit<
            Database["public"]["Tables"]["ai_analysis_jobs"]["Row"],
            Database["public"]["Tables"]["ai_analysis_jobs"]["ComputedFields"]
          >
          _uid: string
        }
        Returns: boolean
      }
      ai_analysis_fail_job: {
        Args: { _error: string; _job_id: string }
        Returns: {
          asset_key: string
          asset_type: string
          completed_at: string | null
          created_at: string
          data_timestamp: string | null
          display_symbol: string | null
          error: string | null
          expiration_reason: string | null
          expires_at: string | null
          failed_at: string | null
          generated_at: string | null
          id: string
          market_session: string | null
          market_state: string | null
          notified_at: string | null
          progress: number
          result: Json | null
          started_at: string | null
          status: string
          symbol: string
          timeframe: string | null
          user_id: string
          volatility_snapshot: Json | null
        }
        SetofOptions: {
          from: "*"
          to: "ai_analysis_jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_analysis_latest: {
        Args: { _asset_key: string }
        Returns: {
          asset_key: string
          asset_type: string
          completed_at: string | null
          created_at: string
          data_timestamp: string | null
          display_symbol: string | null
          error: string | null
          expiration_reason: string | null
          expires_at: string | null
          failed_at: string | null
          generated_at: string | null
          id: string
          market_session: string | null
          market_state: string | null
          notified_at: string | null
          progress: number
          result: Json | null
          started_at: string | null
          status: string
          symbol: string
          timeframe: string | null
          user_id: string
          volatility_snapshot: Json | null
        }
        SetofOptions: {
          from: "*"
          to: "ai_analysis_jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_analysis_reap_stale: {
        Args: { _asset_key: string; _uid: string }
        Returns: undefined
      }
      ai_analysis_release_job: {
        Args: { _job_id: string; _reason?: string }
        Returns: {
          asset_key: string
          asset_type: string
          completed_at: string | null
          created_at: string
          data_timestamp: string | null
          display_symbol: string | null
          error: string | null
          expiration_reason: string | null
          expires_at: string | null
          failed_at: string | null
          generated_at: string | null
          id: string
          market_session: string | null
          market_state: string | null
          notified_at: string | null
          progress: number
          result: Json | null
          started_at: string | null
          status: string
          symbol: string
          timeframe: string | null
          user_id: string
          volatility_snapshot: Json | null
        }
        SetofOptions: {
          from: "*"
          to: "ai_analysis_jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_analysis_start_job: {
        Args: {
          _asset_key: string
          _asset_type: string
          _display_symbol?: string
          _force?: boolean
          _symbol: string
          _timeframe?: string
        }
        Returns: {
          asset_key: string
          asset_type: string
          completed_at: string | null
          created_at: string
          data_timestamp: string | null
          display_symbol: string | null
          error: string | null
          expiration_reason: string | null
          expires_at: string | null
          failed_at: string | null
          generated_at: string | null
          id: string
          market_session: string | null
          market_state: string | null
          notified_at: string | null
          progress: number
          result: Json | null
          started_at: string | null
          status: string
          symbol: string
          timeframe: string | null
          user_id: string
          volatility_snapshot: Json | null
        }
        SetofOptions: {
          from: "*"
          to: "ai_analysis_jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      allocate_daily_credits_for_all: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      allocate_daily_subscription_credits: {
        Args: { _user_id: string }
        Returns: Json
      }
      arm_crypto_sip_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      assert_not_banned: { Args: { _user_id?: string }; Returns: undefined }
      assert_permission: { Args: { _permission: string }; Returns: undefined }
      assign_experiment_variant: { Args: { _key: string }; Returns: Json }
      auto_ban_user: {
        Args: {
          _reason: string
          _signals?: Json
          _source: string
          _user_id: string
        }
        Returns: Json
      }
      award_xp: { Args: { _amount: number; _user_id: string }; Returns: Json }
      billing_period_key: { Args: { _cycle_start: string }; Returns: string }
      can_cloud_sync: { Args: Record<PropertyKey, never>; Returns: boolean }
      cancel_limit_order: {
        Args: { _order_id: string; _user_id: string }
        Returns: Json
      }
      cancel_my_account_deletion: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      check_ai_daily_token_quota: {
        Args: {
          _max_requests?: number
          _max_tokens?: number
          _tokens: number
          _user_id: string
        }
        Returns: Json
      }
      check_and_increment_xp_cap: {
        Args: { _action_type: string; _cap: number; _user_id: string }
        Returns: boolean
      }
      check_in_streak: { Args: { _user_id: string }; Returns: Json }
      check_my_ban_status: { Args: Record<PropertyKey, never>; Returns: Json }
      check_rate_limit: {
        Args: {
          _key: string
          _max: number
          _scope: string
          _window_seconds: number
        }
        Returns: Json
      }
      claim_achievement: { Args: { _achievement_id: string }; Returns: string }
      claim_achievement_verified: {
        Args: { _achievement_id: string }
        Returns: string
      }
      claim_billing_events: {
        Args: { _limit?: number }
        Returns: {
          attempt_count: number
          created_at: string
          event_type: string
          id: string
          last_error: string | null
          last_error_category: string | null
          next_retry_at: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          provider: string
          provider_event_id: string | null
          provider_payment_id: string | null
          provider_subscription_id: string | null
          received_at: string
          status: string
          updated_at: string
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "billing_provider_events"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_daily_mission_bonus: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      claim_orphan_play_purchase: {
        Args: { _purchase_token: string; _user_id: string }
        Returns: undefined
      }
      cleanup_ai_rate_limits: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      cleanup_cron_job_run_details: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_diagnostic_retention: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_expired_idempotency_keys: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cleanup_expired_news: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cleanup_old_notifications: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_order_execution_events: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_pg_net_responses: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_push_delivery_retention: {
        Args: { p_batch?: number; p_max_batches?: number }
        Returns: number
      }
      cleanup_stock_quotes_cache: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      complete_minimal_account_setup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      consume_credits: {
        Args: {
          _amount: number
          _metadata?: Json
          _reference_id: string
          _source: string
          _user_id: string
        }
        Returns: Json
      }
      consume_credits_v2: {
        Args: {
          _amount: number
          _idempotency_key: string
          _metadata?: Json
          _reference_id: string
          _request_hash?: string
          _source: string
          _user_id: string
        }
        Returns: Json
      }
      current_plan_id: { Args: { _user_id: string }; Returns: string }
      current_user_roles: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["app_role"][]
      }
      cycle_period_key: { Args: { _cycle_start: string }; Returns: string }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      delete_expired_notifications: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      detach_device_token: {
        Args: { _token?: string; _user_id: string }
        Returns: undefined
      }
      dispatch_due_crypto_sips: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      effective_paid_plan: { Args: { _user_id: string }; Returns: string }
      email_dispatch_claim: {
        Args: {
          _key: string
          _lease_seconds?: number
          _owner: string
          _payload_hash: string
          _recipient: string
          _template: string
        }
        Returns: string
      }
      email_dispatch_finish: {
        Args: {
          _error?: string
          _key: string
          _owner: string
          _provider_message_id?: string
          _status: string
        }
        Returns: boolean
      }
      email_has_onboarded_profile: {
        Args: { _email: string }
        Returns: boolean
      }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      ensure_credit_balance: { Args: { _user_id: string }; Returns: undefined }
      ensure_my_account: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      ensure_user_account: {
        Args: { _email: string; _full_name?: string; _user_id: string }
        Returns: undefined
      }
      execute_bracket_leg: {
        Args: {
          _current_price: number
          _order_id: string
          _reason: string
          _user_id: string
        }
        Returns: Json
      }
      execute_limit_buy_order: {
        Args: {
          _current_price: number
          _order_id: string
          _reason?: string
          _user_id: string
        }
        Returns: Json
      }
      execute_limit_sell_order: {
        Args: {
          _current_price: number
          _order_id: string
          _reason?: string
          _user_id: string
        }
        Returns: Json
      }
      execute_sip_allocation:
        | {
            Args: {
              _amount: number
              _asset_type: string
              _execution_key: string
              _market: string
              _next_run_at: string
              _next_target_date?: string
              _plan_id: string
              _price: number
              _quantity: number
              _reason?: string
              _symbol: string
              _user_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              _amount: number
              _asset_type: string
              _execution_key: string
              _market: string
              _next_run_at: string
              _plan_id: string
              _price: number
              _quantity: number
              _reason?: string
              _symbol: string
              _user_id: string
            }
            Returns: Json
          }
      execute_sip_sell_order: {
        Args: {
          _current_price: number
          _order_id: string
          _reason?: string
          _user_id: string
        }
        Returns: Json
      }
      expire_lapsed_plans: { Args: Record<PropertyKey, never>; Returns: Json }
      expire_limit_order: {
        Args: { _order_id: string; _reason?: string; _user_id: string }
        Returns: Json
      }
      expire_overdue_subscriptions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      fill_sip_sell_order: {
        Args: { _fill_price: number; _order_id: string }
        Returns: Json
      }
      finalize_google_play_purchase: {
        Args: {
          _acknowledged?: boolean
          _consumed?: boolean
          _purchase_token: string
          _user_id: string
        }
        Returns: Json
      }
      fno_claim_ingestion: {
        Args: { p_key: string; p_lease_seconds?: number; p_owner: string }
        Returns: boolean
      }
      fno_claim_order_events: {
        Args: { _limit?: number; _token: string }
        Returns: {
          attempts: number
          claim_token: string | null
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          event: NonNullable<Json>
          event_key: string
          last_error: string | null
          status: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "fno_order_events"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      fno_claim_order_tick: { Args: { _token: string }; Returns: boolean }
      fno_commit_account: {
        Args: {
          _expected_version: number
          _orders?: Json
          _state: Json
          _trades?: Json
          _user_id: string
        }
        Returns: number
      }
      fno_commit_order_account: {
        Args: {
          _events: Json
          _expected_version: number
          _orders: Json
          _state: Json
          _trades: Json
          _user_id: string
        }
        Returns: number
      }
      fno_dispatch_order_tick: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      fno_finish_ingestion: {
        Args: {
          p_duration: number
          p_error?: string
          p_evidence: string
          p_fingerprint: string
          p_interval_seconds: number
          p_key: string
          p_owner: string
          p_release_at: string
          p_requests: number
          p_restricted?: boolean
          p_retention_seconds: number
          p_snapshot: Json
        }
        Returns: boolean
      }
      fno_order_candidates: {
        Args: { _after?: string; _limit?: number }
        Returns: {
          user_id: string
        }[]
      }
      fno_release_order_tick: { Args: { _token: string }; Returns: undefined }
      fno_replace_discovery: {
        Args: { p_instruments: Json; p_source: string }
        Returns: number
      }
      fno_settlement_candidates: {
        Args: { _after?: string; _limit?: number }
        Returns: {
          user_id: string
        }[]
      }
      fno_sync_order_schedule: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      get_admin_dashboard_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_cron_secret: { Args: Record<PropertyKey, never>; Returns: string }
      get_order_system_diagnostics: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      grant_credits: {
        Args: {
          _amount: number
          _bucket: string
          _metadata?: Json
          _reference_id: string
          _source: string
          _type: string
          _user_id: string
        }
        Returns: Json
      }
      grant_credits_v2: {
        Args: {
          _amount: number
          _bucket: string
          _idempotency_key: string
          _metadata?: Json
          _reference_id: string
          _request_hash?: string
          _source: string
          _user_id: string
        }
        Returns: Json
      }
      gtt_sync_eval_schedule: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      has_permission: {
        Args: { _permission: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_plausible_phone:
        | { Args: { _phone: string }; Returns: boolean }
        | { Args: { _country: string; _phone: string }; Returns: boolean }
      is_user_banned: { Args: { _user_id: string }; Returns: boolean }
      log_user_ip: {
        Args: {
          _country?: string
          _ip_hash: string
          _ua_hash?: string
          _user_id: string
        }
        Returns: undefined
      }
      mark_google_play_entitlement_state: {
        Args: {
          _auto_renewing: boolean
          _cancel_reason?: string
          _expiry_time: string
          _google_state: string
          _plan: string
          _product_id: string
          _purchase_token: string
          _user_id: string
        }
        Returns: Json
      }
      market_session_due_users: {
        Args: { p_after: string; p_conds: Json; p_limit: number }
        Returns: {
          market_schedule_preferences: Json
          selected_notification_markets: string[]
          user_id: string
          user_timezone: string
        }[]
      }
      market_session_users: {
        Args: { p_after: string; p_limit: number }
        Returns: {
          market_schedule_preferences: Json
          selected_notification_markets: string[]
          user_id: string
          user_timezone: string
        }[]
      }
      milestone_portfolio_candidates: {
        Args: { p_after: string; p_limit: number }
        Returns: {
          bal_native: number
          bal_usd: number
          existing_keys: string[]
          pos_native: number
          pos_usd: number
          user_id: string
        }[]
      }
      milestone_profit_candidates: {
        Args: {
          p_after: string
          p_limit: number
          p_since: string
          p_until: string
        }
        Returns: {
          existing_keys: string[]
          realized_native: number
          realized_usd: number
          user_id: string
        }[]
      }
      modify_sl_tp: {
        Args: { _new_price: number; _order_id: string; _user_id: string }
        Returns: Json
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      my_account_deletion_request: {
        Args: Record<PropertyKey, never>
        Returns: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          completed_at: string | null
          created_at: string
          email: string | null
          id: string
          platform: string | null
          reason: string | null
          requested_at: string
          scheduled_purge_at: string
          status: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "account_deletion_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      normalize_timezone: { Args: { _tz: string }; Returns: string }
      not_banned: { Args: { _user_id?: string }; Returns: boolean }
      notif_eligible_devices: {
        Args: {
          p_after: string
          p_col: string
          p_limit: number
          p_market: string
        }
        Returns: {
          first_name: string
          platform: string
          token: string
          token_id: string
          user_id: string
        }[]
      }
      place_bracket_order: {
        Args: {
          _entry_price: number
          _quantity: number
          _side?: string
          _stock_name: string
          _stop_loss_price: number
          _symbol: string
          _target_price: number
          _user_id: string
          _yahoo_symbol: string
        }
        Returns: Json
      }
      place_limit_buy_order:
        | {
            Args: {
              _limit_price: number
              _quantity: number
              _stock_name: string
              _symbol: string
              _user_id: string
              _yahoo_symbol: string
            }
            Returns: Json
          }
        | {
            Args: {
              _allow_market_fallback?: boolean
              _expires_at?: string
              _limit_price: number
              _quantity: number
              _stock_name: string
              _symbol: string
              _time_in_force?: string
              _timeout_at?: string
              _user_id: string
              _yahoo_symbol: string
            }
            Returns: Json
          }
      place_limit_sell_order:
        | {
            Args: {
              _limit_price: number
              _quantity: number
              _stock_name: string
              _symbol: string
              _user_id: string
              _yahoo_symbol: string
            }
            Returns: Json
          }
        | {
            Args: {
              _allow_market_fallback?: boolean
              _expires_at?: string
              _limit_price: number
              _quantity: number
              _stock_name: string
              _symbol: string
              _time_in_force?: string
              _timeout_at?: string
              _user_id: string
              _yahoo_symbol: string
            }
            Returns: Json
          }
      play_renewal_evidence: {
        Args: { _new: Json; _old: Json; _product: string }
        Returns: {
          amount: number
          order_id: string
          purchase_time: string
        }[]
      }
      portfolio_alert_symbols: {
        Args: Record<PropertyKey, never>
        Returns: {
          kind: string
          symbol: string
        }[]
      }
      portfolio_mover_holders: {
        Args: { p_after: string; p_limit: number; p_symbols: string[] }
        Returns: {
          holdings: Json
          markets: string[]
          tz: string
          user_id: string
        }[]
      }
      preview_sip_fifo_sell: {
        Args: { _holding_id: string; _quantity: number }
        Returns: Json
      }
      process_apple_payment: {
        Args: {
          _credit_bucket: string
          _credit_source: string
          _credits: number
          _daily_credits: number
          _environment: string
          _expires_at: string
          _monthly_credits: number
          _original_transaction_id: string
          _plan: string
          _product_id: string
          _product_type: string
          _purchase_time?: string
          _raw?: Json
          _transaction_id: string
          _user_id: string
        }
        Returns: Json
      }
      process_google_play_payment:
        | {
            Args: {
              _acknowledged: boolean
              _consumed: boolean
              _credit_bucket?: string
              _credit_reference_id?: string
              _credit_source?: string
              _credit_type?: string
              _credits: number
              _daily_credits?: number
              _expires_at: string
              _monthly_credits?: number
              _order_id: string
              _plan?: string
              _product_id: string
              _product_type: string
              _purchase_state: string
              _purchase_token: string
              _raw_response?: Json
              _user_id: string
              _verified_product_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              _acknowledged: boolean
              _consumed: boolean
              _credit_bucket?: string
              _credit_reference_id?: string
              _credit_source?: string
              _credit_type?: string
              _credits: number
              _daily_credits?: number
              _expires_at: string
              _monthly_credits?: number
              _order_id: string
              _plan?: string
              _product_id: string
              _product_type: string
              _purchase_state: string
              _purchase_time?: string
              _purchase_token: string
              _raw_response?: Json
              _user_id: string
              _verified_product_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              _acknowledged: boolean
              _consumed: boolean
              _credit_bucket?: string
              _credit_reference_id?: string
              _credit_source?: string
              _credit_type?: string
              _credits: number
              _daily_credits?: number
              _expires_at: string
              _monthly_credits?: number
              _order_id: string
              _plan?: string
              _product_id: string
              _product_type: string
              _purchase_state: string
              _purchase_time?: string
              _purchase_token: string
              _quantity?: number
              _raw_response?: Json
              _user_id: string
              _verified_product_id: string
            }
            Returns: Json
          }
      product_inr_price: { Args: { _product_id: string }; Returns: number }
      pt_claim_cash_reward: { Args: { _amount: number }; Returns: Json }
      pt_crypto_cancel_order: {
        Args: {
          _order_id: string
          _reason: string
          _status?: string
          _user_id: string
        }
        Returns: Json
      }
      pt_crypto_fill_order: {
        Args: {
          _breakdown: Json
          _charges: number
          _fill_account_price_inr: number
          _fill_price_usd: number
          _order_id: string
          _user_id: string
        }
        Returns: Json
      }
      pt_crypto_place_order: {
        Args: {
          _account_price_inr: number
          _bracket_group_id: string
          _category: string
          _display_currency: string
          _expires_at: string
          _limit_price_usd: number
          _lock_amount: number
          _order_id: string
          _pair: string
          _parent_order_id: string
          _quantity: number
          _side: string
          _stop_usd: number
          _target_usd: number
          _user_id: string
        }
        Returns: Json
      }
      pt_ensure_balance: { Args: Record<PropertyKey, never>; Returns: Json }
      pt_market_buy: {
        Args: {
          _breakdown: Json
          _charges: number
          _currency: string
          _market: string
          _position_id: string
          _price: number
          _quantity: number
          _release_order_amount?: number
          _symbol: string
          _trade_id: string
          _user_id: string
        }
        Returns: Json
      }
      pt_market_sell: {
        Args: {
          _breakdown: Json
          _charges: number
          _market: string
          _position_id: string
          _price: number
          _quantity: number
          _symbol: string
          _trade_id: string
          _user_id: string
        }
        Returns: Json
      }
      pt_release_legacy_crypto_lock: {
        Args: { _claimed: number; _user_id: string }
        Returns: Json
      }
      pt_resync_locked_balance: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      push_alert_claim: {
        Args: {
          p_category: string
          p_key: string
          p_lease_seconds: number
          p_max_attempts: number
          p_token: string
        }
        Returns: {
          attempts: number
          claimed: boolean
          reason: string
        }[]
      }
      queue_sip_sell_order: {
        Args: { _holding_id: string; _limit_price: number; _quantity: number }
        Returns: Json
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      recalc_achievement_profit: {
        Args: {
          _extra_realized?: number
          _extra_unrealized?: number
          _user_id: string
        }
        Returns: {
          out_current: number
          out_highest: number
          out_last_recalc: string
        }[]
      }
      recalc_achievement_profit_all: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      reconcile_credit_balances: { Args: { _limit?: number }; Returns: Json }
      record_abuse_event: {
        Args: {
          _country: string
          _event_type: string
          _fingerprint_hash: string
          _function_name: string
          _ip_hash: string
          _metadata?: Json
          _severity: string
          _ua_hash: string
          _user_id: string
        }
        Returns: string
      }
      record_experiment_event: {
        Args: {
          _event_type: string
          _experiment_key: string
          _metadata?: Json
          _metric_key?: string
          _value?: number
        }
        Returns: undefined
      }
      record_ledger_entry: {
        Args: {
          _bucket: string
          _delta: number
          _idempotency_key: string
          _kind: string
          _metadata?: Json
          _reference_id: string
          _request_hash?: string
          _source: string
          _user_id: string
        }
        Returns: Json
      }
      record_limit_order_currency: {
        Args: {
          _fx_rate: number
          _order_id: string
          _price_currency: string
          _user_id: string
        }
        Returns: Json
      }
      record_orphan_play_purchase: {
        Args: {
          _expiry_time?: string
          _notification_type?: number
          _order_id?: string
          _play_state?: string
          _product_id: string
          _product_type?: string
          _purchase_time?: string
          _purchase_token: string
          _raw?: Json
          _region_code?: string
        }
        Returns: undefined
      }
      register_device_token: {
        Args: {
          _device_info?: Json
          _platform: string
          _token: string
          _user_id: string
        }
        Returns: undefined
      }
      renew_monthly_credits_for_all: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      replay_commit_checkpoint: {
        Args: {
          _contract_id: string
          _cursor: number
          _expected_version: number
          _session_id: string
          _speed: number
          _state: Json
          _timeframe: number
          _user_id: string
        }
        Returns: Json
      }
      request_account_deletion: {
        Args: { _platform?: string; _reason?: string }
        Returns: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          completed_at: string | null
          created_at: string
          email: string | null
          id: string
          platform: string | null
          reason: string | null
          requested_at: string
          scheduled_purge_at: string
          status: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "account_deletion_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      request_is_local_first: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      reroll_daily_mission: {
        Args: {
          _mission_db_id: string
          _new_description: string
          _new_mission_id: string
          _new_target: number
          _new_title: string
          _new_xp_reward: number
          _user_id: string
        }
        Returns: Json
      }
      reschedule_limit_order: {
        Args: {
          _expires_at?: string
          _order_id: string
          _timeout_at?: string
          _user_id: string
        }
        Returns: Json
      }
      resolve_user_price_country: {
        Args: {
          _billing_country?: string
          _ip_country?: string
          _user_id: string
        }
        Returns: string
      }
      rollup_admin_daily_stats: { Args: { p_days?: number }; Returns: number }
      save_custom_margin: { Args: { _settings?: Json }; Returns: Json }
      sell_sip_units: {
        Args: {
          _holding_id: string
          _price: number
          _quantity: number
          _user_id: string
        }
        Returns: Json
      }
      sync_apple_subscription_state: {
        Args: {
          _auto_renew: boolean
          _expires_at: string
          _original_transaction_id: string
          _product_id?: string
          _raw?: Json
          _status: string
        }
        Returns: Json
      }
      sync_expired_google_play_entitlement: {
        Args: { _user_id: string }
        Returns: Json
      }
      sync_legacy_credit_balance: {
        Args: { _user_id: string }
        Returns: undefined
      }
      tools_claim_breadth: {
        Args: { _market: string; _owner: string }
        Returns: boolean
      }
      tools_commit_breadth: {
        Args: { _market: string; _owner: string; _snapshot: Json }
        Returns: boolean
      }
      tools_effective_margin: { Args: { _user_id: string }; Returns: Json }
      tools_margin_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      update_mission_progress: {
        Args: { _mission_id: string; _user_id: string }
        Returns: Json
      }
      user_credit_history: {
        Args: { _limit?: number; _user_id: string }
        Returns: {
          balance_after: number
          bucket: string
          created_at: string
          delta: number
          id: string
          idempotency_key: string
          kind: string
          metadata: NonNullable<Json>
          reference_id: string | null
          request_hash: string | null
          source: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "credit_ledger"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      watchlist_alert_symbols: {
        Args: Record<PropertyKey, never>
        Returns: {
          symbol: string
        }[]
      }
      watchlist_mover_subscribers: {
        Args: { p_after: string; p_limit: number; p_symbols: string[] }
        Returns: {
          symbols: string[]
          user_id: string
        }[]
      }
      watchlist_mover_subscribers_page: {
        Args: { p_after: string; p_limit: number; p_symbols: string[] }
        Returns: {
          eligible: boolean
          symbols: string[]
          user_id: string
        }[]
      }
      write_admin_audit: {
        Args: {
          _action: string
          _metadata?: Json
          _target_id: string
          _target_type: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "super_admin" | "admin" | "moderator" | "support" | "analyst"
      gtt_dir: "above" | "below"
      gtt_status: "active" | "triggered" | "cancelled" | "expired" | "rejected"
      gtt_type: "single" | "oco"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["super_admin", "admin", "moderator", "support", "analyst"],
      gtt_dir: ["above", "below"],
      gtt_status: ["active", "triggered", "cancelled", "expired", "rejected"],
      gtt_type: ["single", "oco"],
    },
  },
} as const
