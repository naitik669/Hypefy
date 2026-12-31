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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      app_locks: {
        Row: {
          app_biometric_enabled: boolean
          app_pin_hash: string | null
          app_pin_set_at: string | null
          chat_pin_hash: string | null
          chat_pin_len: number | null
          chat_pin_set_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          app_biometric_enabled?: boolean
          app_pin_hash?: string | null
          app_pin_set_at?: string | null
          chat_pin_hash?: string | null
          chat_pin_len?: number | null
          chat_pin_set_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          app_biometric_enabled?: boolean
          app_pin_hash?: string | null
          app_pin_set_at?: string | null
          chat_pin_hash?: string | null
          chat_pin_len?: number | null
          chat_pin_set_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      auth_sessions_seen: {
        Row: {
          first_seen: string
          label: string | null
          last_seen: string | null
          session_id: string
          user_id: string
        }
        Insert: {
          first_seen?: string
          label?: string | null
          last_seen?: string | null
          session_id: string
          user_id: string
        }
        Update: {
          first_seen?: string
          label?: string | null
          last_seen?: string | null
          session_id?: string
          user_id?: string
        }
        Relationships: []
      }
      billing_events: {
        Row: {
          event_id: string
          received_at: string
          type: string
        }
        Insert: {
          event_id: string
          received_at?: string
          type: string
        }
        Update: {
          event_id?: string
          received_at?: string
          type?: string
        }
        Relationships: []
      }
      blocked_media: {
        Row: {
          added_at: string
          added_by: string | null
          hash: unknown
          note: string | null
          source: string
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          hash: unknown
          note?: string | null
          source?: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          hash?: unknown
          note?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "blocked_media_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      blocked_users: {
        Row: {
          blocked_id: string | null
          blocker_id: string | null
          created_at: string | null
          id: string
        }
        Insert: {
          blocked_id?: string | null
          blocker_id?: string | null
          created_at?: string | null
          id?: string
        }
        Update: {
          blocked_id?: string | null
          blocker_id?: string | null
          created_at?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "blocked_users_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blocked_users_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      call_sessions: {
        Row: {
          answered_at: string | null
          caller_id: string | null
          conversation_id: string | null
          created_at: string | null
          ended_at: string | null
          id: string
          quick_reply: string | null
          receiver_id: string | null
          started_at: string | null
          status: string
          type: string
        }
        Insert: {
          answered_at?: string | null
          caller_id?: string | null
          conversation_id?: string | null
          created_at?: string | null
          ended_at?: string | null
          id?: string
          quick_reply?: string | null
          receiver_id?: string | null
          started_at?: string | null
          status?: string
          type: string
        }
        Update: {
          answered_at?: string | null
          caller_id?: string | null
          conversation_id?: string | null
          created_at?: string | null
          ended_at?: string | null
          id?: string
          quick_reply?: string | null
          receiver_id?: string | null
          started_at?: string | null
          status?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_sessions_caller_id_fkey"
            columns: ["caller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_sessions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_sessions_receiver_id_fkey"
            columns: ["receiver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      close_friends: {
        Row: {
          created_at: string
          friend_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          friend_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          friend_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "close_friends_friend_id_fkey"
            columns: ["friend_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "close_friends_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_items: {
        Row: {
          added_by: string | null
          collection_id: string
          created_at: string
          id: string
          post_id: string | null
          shot_id: string | null
          track: Json | null
          track_id: string | null
        }
        Insert: {
          added_by?: string | null
          collection_id: string
          created_at?: string
          id?: string
          post_id?: string | null
          shot_id?: string | null
          track?: Json | null
          track_id?: string | null
        }
        Update: {
          added_by?: string | null
          collection_id?: string
          created_at?: string
          id?: string
          post_id?: string | null
          shot_id?: string | null
          track?: Json | null
          track_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "collection_items_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_items_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_items_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_items_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_members: {
        Row: {
          collection_id: string
          created_at: string
          invited_by: string | null
          joined_at: string | null
          status: string
          user_id: string
        }
        Insert: {
          collection_id: string
          created_at?: string
          invited_by?: string | null
          joined_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          collection_id?: string
          created_at?: string
          invited_by?: string | null
          joined_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_members_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      collections: {
        Row: {
          color: string | null
          cover_url: string | null
          created_at: string
          emoji: string | null
          id: string
          name: string
          position: number
          user_id: string
        }
        Insert: {
          color?: string | null
          cover_url?: string | null
          created_at?: string
          emoji?: string | null
          id?: string
          name: string
          position?: number
          user_id: string
        }
        Update: {
          color?: string | null
          cover_url?: string | null
          created_at?: string
          emoji?: string | null
          id?: string
          name?: string
          position?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          body: string
          created_at: string
          deleted_at: string | null
          hype_count: number
          id: string
          image_url: string | null
          parent_id: string | null
          pinned_at: string | null
          post_id: string | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          shot_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          deleted_at?: string | null
          hype_count?: number
          id?: string
          image_url?: string | null
          parent_id?: string | null
          pinned_at?: string | null
          post_id?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          shot_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          deleted_at?: string | null
          hype_count?: number
          id?: string
          image_url?: string | null
          parent_id?: string | null
          pinned_at?: string | null
          post_id?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          shot_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_display_names: {
        Row: {
          conversation_id: string
          created_at: string
          nickname: string
          set_by: string | null
          subject_id: string
          updated_at: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          nickname: string
          set_by?: string | null
          subject_id: string
          updated_at?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          nickname?: string
          set_by?: string | null
          subject_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_display_names_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_display_names_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_display_names_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_invites: {
        Row: {
          code: string
          conversation_id: string
          created_at: string
          created_by: string | null
          requires_approval: boolean
        }
        Insert: {
          code: string
          conversation_id: string
          created_at?: string
          created_by?: string | null
          requires_approval?: boolean
        }
        Update: {
          code?: string
          conversation_id?: string
          created_at?: string
          created_by?: string | null
          requires_approval?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "conversation_invites_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_join_requests: {
        Row: {
          conversation_id: string
          created_at: string
          user_id: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_join_requests_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_join_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_members: {
        Row: {
          archived_at: string | null
          blocked_at: string | null
          conversation_id: string
          created_at: string
          hidden_at: string | null
          last_read_at: string | null
          locked_at: string | null
          muted_at: string | null
          muted_until: string | null
          pinned_at: string | null
          request_accepted: boolean | null
          role: string
          user_id: string
        }
        Insert: {
          archived_at?: string | null
          blocked_at?: string | null
          conversation_id: string
          created_at?: string
          hidden_at?: string | null
          last_read_at?: string | null
          locked_at?: string | null
          muted_at?: string | null
          muted_until?: string | null
          pinned_at?: string | null
          request_accepted?: boolean | null
          role?: string
          user_id: string
        }
        Update: {
          archived_at?: string | null
          blocked_at?: string | null
          conversation_id?: string
          created_at?: string
          hidden_at?: string | null
          last_read_at?: string | null
          locked_at?: string | null
          muted_at?: string | null
          muted_until?: string | null
          pinned_at?: string | null
          request_accepted?: boolean | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_members_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_nicknames: {
        Row: {
          conversation_id: string
          created_at: string
          nickname: string
          owner_id: string
          subject_id: string
          updated_at: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          nickname: string
          owner_id: string
          subject_id: string
          updated_at?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          nickname?: string
          owner_id?: string
          subject_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_nicknames_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_nicknames_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_nicknames_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          auto_delete_after: string | null
          avatar_url: string | null
          created_at: string
          created_by: string | null
          id: string
          last_message_at: string
          last_message_id: string | null
          screenshot_alert_at: string | null
          theme: string | null
          title: string | null
          type: string
          updated_at: string | null
          vanish_mode: boolean
        }
        Insert: {
          auto_delete_after?: string | null
          avatar_url?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          last_message_at?: string
          last_message_id?: string | null
          screenshot_alert_at?: string | null
          theme?: string | null
          title?: string | null
          type?: string
          updated_at?: string | null
          vanish_mode?: boolean
        }
        Update: {
          auto_delete_after?: string | null
          avatar_url?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          last_message_at?: string
          last_message_id?: string | null
          screenshot_alert_at?: string | null
          theme?: string | null
          title?: string | null
          type?: string
          updated_at?: string | null
          vanish_mode?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "conversations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_daily_stats: {
        Row: {
          captured_at: string
          day: string
          followers: number
          user_id: string
          views: number
        }
        Insert: {
          captured_at?: string
          day: string
          followers?: number
          user_id: string
          views?: number
        }
        Update: {
          captured_at?: string
          day?: string
          followers?: number
          user_id?: string
          views?: number
        }
        Relationships: [
          {
            foreignKeyName: "creator_daily_stats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      diary_archive: {
        Row: {
          audience: string
          color: string | null
          ended_at: string
          ended_how: string
          id: string
          image_url: string | null
          text: string
          track: Json | null
          user_id: string
          written_at: string
        }
        Insert: {
          audience: string
          color?: string | null
          ended_at?: string
          ended_how: string
          id?: string
          image_url?: string | null
          text: string
          track?: Json | null
          user_id: string
          written_at: string
        }
        Update: {
          audience?: string
          color?: string | null
          ended_at?: string
          ended_how?: string
          id?: string
          image_url?: string | null
          text?: string
          track?: Json | null
          user_id?: string
          written_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "diary_archive_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      favorites: {
        Row: {
          created_at: string
          friend_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          friend_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          friend_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_friend_id_fkey"
            columns: ["friend_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      follow_requests: {
        Row: {
          created_at: string
          requester_id: string
          target_id: string
        }
        Insert: {
          created_at?: string
          requester_id: string
          target_id: string
        }
        Update: {
          created_at?: string
          requester_id?: string
          target_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "follow_requests_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follow_requests_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      follows: {
        Row: {
          created_at: string
          follower_id: string
          following_id: string
          id: string
        }
        Insert: {
          created_at?: string
          follower_id: string
          following_id: string
          id?: string
        }
        Update: {
          created_at?: string
          follower_id?: string
          following_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "follows_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follows_following_id_fkey"
            columns: ["following_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ghost_shares: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          created_at: string
          delivered_at: string | null
          expires_at: string
          hyped_at: string | null
          id: string
          kind: string
          post_id: string | null
          recipient_id: string
          sender_id: string
          shot_id: string | null
          week_start: string
        }
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          delivered_at?: string | null
          expires_at?: string
          hyped_at?: string | null
          id?: string
          kind: string
          post_id?: string | null
          recipient_id: string
          sender_id: string
          shot_id?: string | null
          week_start: string
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          delivered_at?: string | null
          expires_at?: string
          hyped_at?: string | null
          id?: string
          kind?: string
          post_id?: string | null
          recipient_id?: string
          sender_id?: string
          shot_id?: string | null
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "ghost_shares_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ghost_shares_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
        ]
      }
      group_call_participants: {
        Row: {
          call_id: string
          joined_at: string
          left_at: string | null
          user_id: string
        }
        Insert: {
          call_id: string
          joined_at?: string
          left_at?: string | null
          user_id: string
        }
        Update: {
          call_id?: string
          joined_at?: string
          left_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_call_participants_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "group_calls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_call_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_calls: {
        Row: {
          conversation_id: string
          ended_at: string | null
          id: string
          started_at: string
          started_by: string
        }
        Insert: {
          conversation_id: string
          ended_at?: string | null
          id?: string
          started_at?: string
          started_by: string
        }
        Update: {
          conversation_id?: string
          ended_at?: string | null
          id?: string
          started_at?: string
          started_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_calls_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_calls_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hashtag_follows: {
        Row: {
          created_at: string
          tag: string
          user_id: string
        }
        Insert: {
          created_at?: string
          tag: string
          user_id: string
        }
        Update: {
          created_at?: string
          tag?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hashtag_follows_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hidden_content: {
        Row: {
          content_id: string
          created_at: string
          kind: string
          user_id: string
        }
        Insert: {
          content_id: string
          created_at?: string
          kind: string
          user_id: string
        }
        Update: {
          content_id?: string
          created_at?: string
          kind?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hidden_content_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hypes: {
        Row: {
          created_at: string
          id: string
          target_id: string
          target_type: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          target_id: string
          target_type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          target_id?: string
          target_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hypes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ip_rate_events: {
        Row: {
          created_at: string
          id: number
          key: string
        }
        Insert: {
          created_at?: string
          id?: never
          key: string
        }
        Update: {
          created_at?: string
          id?: never
          key?: string
        }
        Relationships: []
      }
      media_fingerprints: {
        Row: {
          created_at: string
          hash: unknown
          id: string
          target_id: string
          target_type: string
          url: string
          user_id: string | null
          verified: boolean
        }
        Insert: {
          created_at?: string
          hash: unknown
          id?: string
          target_id: string
          target_type: string
          url: string
          user_id?: string | null
          verified?: boolean
        }
        Update: {
          created_at?: string
          hash?: unknown
          id?: string
          target_id?: string
          target_type?: string
          url?: string
          user_id?: string | null
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "media_fingerprints_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_poll_votes: {
        Row: {
          choice: number
          created_at: string
          message_id: string
          user_id: string
        }
        Insert: {
          choice: number
          created_at?: string
          message_id: string
          user_id: string
        }
        Update: {
          choice?: number
          created_at?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_poll_votes_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_sticker_answers: {
        Row: {
          body: string | null
          created_at: string
          message_id: string
          user_id: string
          value: number | null
        }
        Insert: {
          body?: string | null
          created_at?: string
          message_id: string
          user_id: string
          value?: number | null
        }
        Update: {
          body?: string | null
          created_at?: string
          message_id?: string
          user_id?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "message_sticker_answers_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reports: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          conversation_id: string | null
          created_at: string
          details: string | null
          id: string
          message_id: string | null
          reason: string | null
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          conversation_id?: string | null
          created_at?: string
          details?: string | null
          id?: string
          message_id?: string | null
          reason?: string | null
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          conversation_id?: string | null
          created_at?: string
          details?: string | null
          id?: string
          message_id?: string | null
          reason?: string | null
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reports_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reports_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reports_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string | null
          conversation_id: string
          created_at: string
          edited_at: string | null
          id: string
          is_unsent: boolean
          kind: string
          metadata: Json
          pinned_at: string | null
          pinned_by: string | null
          post_id: string | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          reply_to_id: string | null
          sender_id: string
          shot_id: string | null
          unsent_at: string | null
        }
        Insert: {
          body?: string | null
          conversation_id: string
          created_at?: string
          edited_at?: string | null
          id?: string
          is_unsent?: boolean
          kind?: string
          metadata?: Json
          pinned_at?: string | null
          pinned_by?: string | null
          post_id?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          reply_to_id?: string | null
          sender_id: string
          shot_id?: string | null
          unsent_at?: string | null
        }
        Update: {
          body?: string | null
          conversation_id?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          is_unsent?: boolean
          kind?: string
          metadata?: Json
          pinned_at?: string | null
          pinned_by?: string | null
          post_id?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          reply_to_id?: string | null
          sender_id?: string
          shot_id?: string | null
          unsent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_pinned_by_fkey"
            columns: ["pinned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
        ]
      }
      mfa_recovery_codes: {
        Row: {
          code_hash: string
          created_at: string
          id: number
          used_at: string | null
          user_id: string
        }
        Insert: {
          code_hash: string
          created_at?: string
          id?: never
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          id?: never
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      moderation_actions: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          reason: string | null
          report_id: string | null
          target_id: string
          target_type: string
          target_user_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          report_id?: string | null
          target_id: string
          target_type: string
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          report_id?: string | null
          target_id?: string
          target_type?: string
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "moderation_actions_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_actions_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      muted_users: {
        Row: {
          created_at: string
          muted_id: string
          muter_id: string
        }
        Insert: {
          created_at?: string
          muted_id: string
          muter_id: string
        }
        Update: {
          created_at?: string
          muted_id?: string
          muter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "muted_users_muted_id_fkey"
            columns: ["muted_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "muted_users_muter_id_fkey"
            columns: ["muter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      note_hypes: {
        Row: {
          created_at: string
          hyper_id: string
          note_created_at: string
          note_owner_id: string
        }
        Insert: {
          created_at?: string
          hyper_id: string
          note_created_at: string
          note_owner_id: string
        }
        Update: {
          created_at?: string
          hyper_id?: string
          note_created_at?: string
          note_owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "note_hypes_hyper_id_fkey"
            columns: ["hyper_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "note_hypes_note_owner_id_fkey"
            columns: ["note_owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      note_reactions: {
        Row: {
          created_at: string
          emoji: string
          note_created_at: string
          note_owner_id: string
          reactor_id: string
        }
        Insert: {
          created_at?: string
          emoji: string
          note_created_at: string
          note_owner_id: string
          reactor_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          note_created_at?: string
          note_owner_id?: string
          reactor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "note_reactions_note_owner_id_fkey"
            columns: ["note_owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "note_reactions_reactor_id_fkey"
            columns: ["reactor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          audience: string
          color: string | null
          created_at: string
          expires_at: string
          image_url: string | null
          text: string
          track: Json | null
          user_id: string
        }
        Insert: {
          audience?: string
          color?: string | null
          created_at?: string
          expires_at?: string
          image_url?: string | null
          text: string
          track?: Json | null
          user_id: string
        }
        Update: {
          audience?: string
          color?: string | null
          created_at?: string
          expires_at?: string
          image_url?: string | null
          text?: string
          track?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          actor_id: string | null
          body: string | null
          created_at: string
          id: string
          is_read: boolean
          target_id: string | null
          target_type: string | null
          type: string
          user_id: string
        }
        Insert: {
          actor_id?: string | null
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          target_id?: string | null
          target_type?: string | null
          type: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          target_id?: string | null
          target_type?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      oneshots: {
        Row: {
          conversation_id: string
          expires_at: string
          message_id: string
          opened_at: string | null
          opened_by: string | null
          reaped_at: string | null
          sender_id: string
          storage_path: string
        }
        Insert: {
          conversation_id: string
          expires_at?: string
          message_id: string
          opened_at?: string | null
          opened_by?: string | null
          reaped_at?: string | null
          sender_id: string
          storage_path: string
        }
        Update: {
          conversation_id?: string
          expires_at?: string
          message_id?: string
          opened_at?: string | null
          opened_by?: string | null
          reaped_at?: string | null
          sender_id?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "oneshots_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oneshots_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oneshots_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oneshots_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pinned_viewers: {
        Row: {
          created_at: string
          owner_id: string
          pinned_user_id: string
        }
        Insert: {
          created_at?: string
          owner_id: string
          pinned_user_id: string
        }
        Update: {
          created_at?: string
          owner_id?: string
          pinned_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pinned_viewers_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pinned_viewers_pinned_user_id_fkey"
            columns: ["pinned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_votes: {
        Row: {
          created_at: string
          option_idx: number
          post_id: string
          voter_id: string
        }
        Insert: {
          created_at?: string
          option_idx: number
          post_id: string
          voter_id: string
        }
        Update: {
          created_at?: string
          option_idx?: number
          post_id?: string
          voter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "poll_votes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      post_views: {
        Row: {
          created_at: string
          post_id: string
          viewed_on: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          post_id: string
          viewed_on?: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          viewed_on?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_views_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          archived_at: string | null
          aspect_ratio: number | null
          body: string | null
          caption: string | null
          comment_count: number
          comments_off: boolean
          created_at: string
          hashtags: string[]
          hype_count: number
          id: string
          image_url: string | null
          image_urls: string[]
          media: Json | null
          mentions: string[]
          pinned_at: string | null
          poll: Json | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          repost_count: number
          save_count: number
          share_count: number
          track: Json | null
          updated_at: string
          user_id: string
          view_count: number
        }
        Insert: {
          archived_at?: string | null
          aspect_ratio?: number | null
          body?: string | null
          caption?: string | null
          comment_count?: number
          comments_off?: boolean
          created_at?: string
          hashtags?: string[]
          hype_count?: number
          id?: string
          image_url?: string | null
          image_urls?: string[]
          media?: Json | null
          mentions?: string[]
          pinned_at?: string | null
          poll?: Json | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          repost_count?: number
          save_count?: number
          share_count?: number
          track?: Json | null
          updated_at?: string
          user_id: string
          view_count?: number
        }
        Update: {
          archived_at?: string | null
          aspect_ratio?: number | null
          body?: string | null
          caption?: string | null
          comment_count?: number
          comments_off?: boolean
          created_at?: string
          hashtags?: string[]
          hype_count?: number
          id?: string
          image_url?: string | null
          image_urls?: string[]
          media?: Json | null
          mentions?: string[]
          pinned_at?: string | null
          poll?: Json | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          repost_count?: number
          save_count?: number
          share_count?: number
          track?: Json | null
          updated_at?: string
          user_id?: string
          view_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          active: boolean
          asset_path: string | null
          id: string
          kind: string
          name: string
          offset_x: number
          offset_y: number
          price_paise: number | null
          rotation: number
          scale: number
          sort: number
          tier: string
        }
        Insert: {
          active?: boolean
          asset_path?: string | null
          id: string
          kind: string
          name: string
          offset_x?: number
          offset_y?: number
          price_paise?: number | null
          rotation?: number
          scale?: number
          sort?: number
          tier: string
        }
        Update: {
          active?: boolean
          asset_path?: string | null
          id?: string
          kind?: string
          name?: string
          offset_x?: number
          offset_y?: number
          price_paise?: number | null
          rotation?: number
          scale?: number
          sort?: number
          tier?: string
        }
        Relationships: []
      }
      profile_links: {
        Row: {
          created_at: string
          id: string
          label: string
          position: number
          url: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          label: string
          position?: number
          url: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          position?: number
          url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_views: {
        Row: {
          created_at: string
          profile_id: string
          viewed_on: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          profile_id: string
          viewed_on?: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          viewed_on?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_views_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          accent_id: string
          anthem: Json | null
          avatar_decoration: string | null
          avatar_hue: number | null
          avatar_url: string | null
          badge_revoked: boolean
          banner_color_1: string | null
          banner_color_2: string | null
          banner_id: string | null
          banner_url: string | null
          bio: string | null
          bubble_style: string | null
          card_layout: string
          card_theme: string
          created_at: string
          creator_mode: boolean
          current_vibe: string | null
          date_of_birth: string | null
          display_name: string | null
          dm_privacy: string
          ghost_no_target: boolean
          hide_read_receipts: boolean
          id: string
          interests: string[]
          is_admin: boolean
          is_premium: boolean
          is_private: boolean
          is_verified: boolean
          last_seen_at: string | null
          member_no: number | null
          mention_privacy: string
          name_font: string | null
          name_glow: string | null
          nameplate: string | null
          notif_prefs: Json
          profile_colors: string[] | null
          profile_completed: boolean
          profile_tags: string[]
          pronouns: string | null
          referred_by: string | null
          show_activity: boolean
          show_hypes: boolean
          suspended_at: string | null
          suspended_by: string | null
          suspended_until: string | null
          suspension_reason: string | null
          updated_at: string
          username: string | null
        }
        Insert: {
          accent_id?: string
          anthem?: Json | null
          avatar_decoration?: string | null
          avatar_hue?: number | null
          avatar_url?: string | null
          badge_revoked?: boolean
          banner_color_1?: string | null
          banner_color_2?: string | null
          banner_id?: string | null
          banner_url?: string | null
          bio?: string | null
          bubble_style?: string | null
          card_layout?: string
          card_theme?: string
          created_at?: string
          creator_mode?: boolean
          current_vibe?: string | null
          date_of_birth?: string | null
          display_name?: string | null
          dm_privacy?: string
          ghost_no_target?: boolean
          hide_read_receipts?: boolean
          id: string
          interests?: string[]
          is_admin?: boolean
          is_premium?: boolean
          is_private?: boolean
          is_verified?: boolean
          last_seen_at?: string | null
          member_no?: number | null
          mention_privacy?: string
          name_font?: string | null
          name_glow?: string | null
          nameplate?: string | null
          notif_prefs?: Json
          profile_colors?: string[] | null
          profile_completed?: boolean
          profile_tags?: string[]
          pronouns?: string | null
          referred_by?: string | null
          show_activity?: boolean
          show_hypes?: boolean
          suspended_at?: string | null
          suspended_by?: string | null
          suspended_until?: string | null
          suspension_reason?: string | null
          updated_at?: string
          username?: string | null
        }
        Update: {
          accent_id?: string
          anthem?: Json | null
          avatar_decoration?: string | null
          avatar_hue?: number | null
          avatar_url?: string | null
          badge_revoked?: boolean
          banner_color_1?: string | null
          banner_color_2?: string | null
          banner_id?: string | null
          banner_url?: string | null
          bio?: string | null
          bubble_style?: string | null
          card_layout?: string
          card_theme?: string
          created_at?: string
          creator_mode?: boolean
          current_vibe?: string | null
          date_of_birth?: string | null
          display_name?: string | null
          dm_privacy?: string
          ghost_no_target?: boolean
          hide_read_receipts?: boolean
          id?: string
          interests?: string[]
          is_admin?: boolean
          is_premium?: boolean
          is_private?: boolean
          is_verified?: boolean
          last_seen_at?: string | null
          member_no?: number | null
          mention_privacy?: string
          name_font?: string | null
          name_glow?: string | null
          nameplate?: string | null
          notif_prefs?: Json
          profile_colors?: string[] | null
          profile_completed?: boolean
          profile_tags?: string[]
          pronouns?: string | null
          referred_by?: string | null
          show_activity?: boolean
          show_hypes?: boolean
          suspended_at?: string | null
          suspended_by?: string | null
          suspended_until?: string | null
          suspension_reason?: string | null
          updated_at?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_suspended_by_fkey"
            columns: ["suspended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      purchases: {
        Row: {
          amount_paise: number | null
          created_at: string
          id: string
          product_id: string
          provider: string
          provider_ref: string | null
          user_id: string
        }
        Insert: {
          amount_paise?: number | null
          created_at?: string
          id?: string
          product_id: string
          provider: string
          provider_ref?: string | null
          user_id: string
        }
        Update: {
          amount_paise?: number | null
          created_at?: string
          id?: string
          product_id?: string
          provider?: string
          provider_ref?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchases_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_devices: {
        Row: {
          created_at: string
          platform: string
          session_id: string | null
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          platform: string
          session_id?: string | null
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          platform?: string
          session_id?: string | null
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          p256dh: string
          session_id: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          p256dh: string
          session_id?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          p256dh?: string
          session_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_events: {
        Row: {
          action: string
          created_at: string
          id: number
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: never
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      report_evidence: {
        Row: {
          author_id: string
          body: string | null
          id: string
          image_url: string | null
          kind: string
          message_report_id: string | null
          metadata: Json
          report_id: string | null
          said_at: string
          taken_at: string
        }
        Insert: {
          author_id: string
          body?: string | null
          id?: string
          image_url?: string | null
          kind: string
          message_report_id?: string | null
          metadata?: Json
          report_id?: string | null
          said_at: string
          taken_at?: string
        }
        Update: {
          author_id?: string
          body?: string | null
          id?: string
          image_url?: string | null
          kind?: string
          message_report_id?: string | null
          metadata?: Json
          report_id?: string | null
          said_at?: string
          taken_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_evidence_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_evidence_message_report_id_fkey"
            columns: ["message_report_id"]
            isOneToOne: true
            referencedRelation: "message_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_evidence_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: true
            referencedRelation: "reports"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          created_at: string
          details: string | null
          id: string
          reason: string | null
          reporter_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_id: string
          target_type: string
        }
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          created_at?: string
          details?: string | null
          id?: string
          reason?: string | null
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id: string
          target_type: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          created_at?: string
          details?: string | null
          id?: string
          reason?: string | null
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reposts: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
          via_user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
          via_user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
          via_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reposts_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reposts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reposts_via_user_id_fkey"
            columns: ["via_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_posts: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_posts_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_shots: {
        Row: {
          created_at: string
          id: string
          shot_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          shot_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          shot_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_shots_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_shots_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_sounds: {
        Row: {
          created_at: string
          track: Json
          track_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          track: Json
          track_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          track?: Json
          track_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_sounds_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_messages: {
        Row: {
          body: string
          conversation_id: string
          created_at: string
          id: string
          reply_to_id: string | null
          scheduled_at: string
          sender_id: string
        }
        Insert: {
          body: string
          conversation_id: string
          created_at?: string
          id?: string
          reply_to_id?: string | null
          scheduled_at: string
          sender_id: string
        }
        Update: {
          body?: string
          conversation_id?: string
          created_at?: string
          id?: string
          reply_to_id?: string | null
          scheduled_at?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_posts: {
        Row: {
          aspect_ratio: number | null
          body: string | null
          caption: string | null
          comments_off: boolean
          created_at: string
          hashtags: string[]
          id: string
          image_url: string | null
          image_urls: string[]
          media: Json | null
          mentions: string[]
          poll: Json | null
          scheduled_at: string
          track: Json | null
          user_id: string
        }
        Insert: {
          aspect_ratio?: number | null
          body?: string | null
          caption?: string | null
          comments_off?: boolean
          created_at?: string
          hashtags?: string[]
          id?: string
          image_url?: string | null
          image_urls?: string[]
          media?: Json | null
          mentions?: string[]
          poll?: Json | null
          scheduled_at: string
          track?: Json | null
          user_id: string
        }
        Update: {
          aspect_ratio?: number | null
          body?: string | null
          caption?: string | null
          comments_off?: boolean
          created_at?: string
          hashtags?: string[]
          id?: string
          image_url?: string | null
          image_urls?: string[]
          media?: Json | null
          mentions?: string[]
          poll?: Json | null
          scheduled_at?: string
          track?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_shots: {
        Row: {
          audience: string
          caption: string | null
          comments_off: boolean
          created_at: string
          duration_secs: number | null
          hashtags: string[]
          id: string
          media_url: string
          mentions: string[]
          poster_url: string | null
          scheduled_at: string
          track: Json | null
          trim_end: number | null
          trim_start: number | null
          clip_volume: number | null
          allow_rehype: boolean
          hide_hype_count: boolean
          hide_share_count: boolean
          filter: string | null
          layers: Json
          song_volume: number | null
          user_id: string
        }
        Insert: {
          audience?: string
          caption?: string | null
          comments_off?: boolean
          created_at?: string
          duration_secs?: number | null
          hashtags?: string[]
          id?: string
          media_url: string
          mentions?: string[]
          poster_url?: string | null
          scheduled_at: string
          track?: Json | null
          trim_end?: number | null
          trim_start?: number | null
          clip_volume?: number | null
          allow_rehype?: boolean
          hide_hype_count?: boolean
          hide_share_count?: boolean
          filter?: string | null
          layers?: Json
          song_volume?: number | null
          user_id: string
        }
        Update: {
          audience?: string
          caption?: string | null
          comments_off?: boolean
          created_at?: string
          duration_secs?: number | null
          hashtags?: string[]
          id?: string
          media_url?: string
          mentions?: string[]
          poster_url?: string | null
          scheduled_at?: string
          track?: Json | null
          trim_end?: number | null
          trim_start?: number | null
          clip_volume?: number | null
          allow_rehype?: boolean
          hide_hype_count?: boolean
          hide_share_count?: boolean
          filter?: string | null
          layers?: Json
          song_volume?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_shots_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      share_events: {
        Row: {
          created_at: string
          destination: string
          id: string
          sharer_id: string
          target_id: string
          target_type: string
        }
        Insert: {
          created_at?: string
          destination: string
          id?: string
          sharer_id: string
          target_id: string
          target_type: string
        }
        Update: {
          created_at?: string
          destination?: string
          id?: string
          sharer_id?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_events_sharer_id_fkey"
            columns: ["sharer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shot_reposts: {
        Row: {
          created_at: string
          id: string
          shot_id: string
          user_id: string
          via_user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          shot_id: string
          user_id: string
          via_user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          shot_id?: string
          user_id?: string
          via_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shot_reposts_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shot_reposts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shot_reposts_via_user_id_fkey"
            columns: ["via_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shot_views: {
        Row: {
          created_at: string
          shot_id: string
          viewed_on: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          shot_id: string
          viewed_on?: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          shot_id?: string
          viewed_on?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shot_views_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
        ]
      }
      shot_watch_stats: {
        Row: {
          duration_ms: number
          max_completion: number
          replays: number
          shot_id: string
          updated_at: string
          viewer_id: string
          watched_ms: number
          watched_on: string
        }
        Insert: {
          duration_ms?: number
          max_completion?: number
          replays?: number
          shot_id: string
          updated_at?: string
          viewer_id: string
          watched_ms?: number
          watched_on?: string
        }
        Update: {
          duration_ms?: number
          max_completion?: number
          replays?: number
          shot_id?: string
          updated_at?: string
          viewer_id?: string
          watched_ms?: number
          watched_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "shot_watch_stats_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shot_watch_stats_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shots: {
        Row: {
          archived_at: string | null
          audience: string
          caption: string | null
          comment_count: number
          comments_off: boolean
          created_at: string
          duration_secs: number | null
          hashtags: string[]
          hype_count: number
          id: string
          in_showcase: boolean
          media_url: string
          mentions: string[]
          poster_url: string | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          repost_count: number
          save_count: number
          share_count: number
          track: Json | null
          trim_end: number | null
          trim_start: number | null
          clip_volume: number | null
          allow_rehype: boolean
          hide_hype_count: boolean
          hide_share_count: boolean
          filter: string | null
          layers: Json
          song_volume: number | null
          user_id: string
        }
        Insert: {
          archived_at?: string | null
          audience?: string
          caption?: string | null
          comment_count?: number
          comments_off?: boolean
          created_at?: string
          duration_secs?: number | null
          hashtags?: string[]
          hype_count?: number
          id?: string
          in_showcase?: boolean
          media_url: string
          mentions?: string[]
          poster_url?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          repost_count?: number
          save_count?: number
          share_count?: number
          track?: Json | null
          trim_end?: number | null
          trim_start?: number | null
          clip_volume?: number | null
          allow_rehype?: boolean
          hide_hype_count?: boolean
          hide_share_count?: boolean
          filter?: string | null
          layers?: Json
          song_volume?: number | null
          user_id: string
        }
        Update: {
          archived_at?: string | null
          audience?: string
          caption?: string | null
          comment_count?: number
          comments_off?: boolean
          created_at?: string
          duration_secs?: number | null
          hashtags?: string[]
          hype_count?: number
          id?: string
          in_showcase?: boolean
          media_url?: string
          mentions?: string[]
          poster_url?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          repost_count?: number
          save_count?: number
          share_count?: number
          track?: Json | null
          trim_end?: number | null
          trim_start?: number | null
          clip_volume?: number | null
          allow_rehype?: boolean
          hide_hype_count?: boolean
          hide_share_count?: boolean
          filter?: string | null
          layers?: Json
          song_volume?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shots_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      show_answers: {
        Row: {
          asker_id: string
          body: string
          created_at: string
          id: string
          layer_id: string
          show_id: string
        }
        Insert: {
          asker_id: string
          body: string
          created_at?: string
          id?: string
          layer_id: string
          show_id: string
        }
        Update: {
          asker_id?: string
          body?: string
          created_at?: string
          id?: string
          layer_id?: string
          show_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_answers_asker_id_fkey"
            columns: ["asker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_answers_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
        ]
      }
      show_collab_members: {
        Row: {
          collab_id: string
          invited_at: string
          invited_by: string | null
          joined_at: string | null
          user_id: string
        }
        Insert: {
          collab_id: string
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          user_id: string
        }
        Update: {
          collab_id?: string
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_collab_members_collab_id_fkey"
            columns: ["collab_id"]
            isOneToOne: false
            referencedRelation: "show_collabs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_collab_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_collab_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      show_collabs: {
        Row: {
          created_at: string
          id: string
          owner_id: string
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          title: string
        }
        Insert: {
          created_at?: string
          id?: string
          owner_id: string
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          title: string
        }
        Update: {
          created_at?: string
          id?: string
          owner_id?: string
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_collabs_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_collabs_removed_by_fkey"
            columns: ["removed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      show_countdown_reminders: {
        Row: {
          created_at: string
          layer_id: string
          remind_at: string
          sent_at: string | null
          show_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          layer_id: string
          remind_at: string
          sent_at?: string | null
          show_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          layer_id?: string
          remind_at?: string
          sent_at?: string | null
          show_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_countdown_reminders_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_countdown_reminders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      show_hidden_from: {
        Row: {
          created_at: string
          show_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          show_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          show_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_hidden_from_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_hidden_from_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      show_poll_votes: {
        Row: {
          choice: number
          created_at: string
          layer_id: string
          show_id: string
          voter_id: string
        }
        Insert: {
          choice: number
          created_at?: string
          layer_id: string
          show_id: string
          voter_id: string
        }
        Update: {
          choice?: number
          created_at?: string
          layer_id?: string
          show_id?: string
          voter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_poll_votes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_poll_votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      show_slider_votes: {
        Row: {
          created_at: string
          layer_id: string
          show_id: string
          value: number
          voter_id: string
        }
        Insert: {
          created_at?: string
          layer_id: string
          show_id: string
          value: number
          voter_id: string
        }
        Update: {
          created_at?: string
          layer_id?: string
          show_id?: string
          value?: number
          voter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_slider_votes_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_slider_votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      show_views: {
        Row: {
          created_at: string
          show_id: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          show_id: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          show_id?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_views_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "show_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      showcase_items: {
        Row: {
          caption: string | null
          created_at: string
          id: string
          kind: string
          media_url: string | null
          position: number
          poster_url: string | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          shot_id: string | null
          show_id: string | null
          showcase_id: string
        }
        Insert: {
          caption?: string | null
          created_at?: string
          id?: string
          kind: string
          media_url?: string | null
          position?: number
          poster_url?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          shot_id?: string | null
          show_id?: string | null
          showcase_id: string
        }
        Update: {
          caption?: string | null
          created_at?: string
          id?: string
          kind?: string
          media_url?: string | null
          position?: number
          poster_url?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          shot_id?: string | null
          show_id?: string | null
          showcase_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "showcase_items_shot_id_fkey"
            columns: ["shot_id"]
            isOneToOne: false
            referencedRelation: "shots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "showcase_items_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "showcase_items_showcase_id_fkey"
            columns: ["showcase_id"]
            isOneToOne: false
            referencedRelation: "showcases"
            referencedColumns: ["id"]
          },
        ]
      }
      showcases: {
        Row: {
          cover_url: string | null
          created_at: string
          id: string
          position: number
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          cover_url?: string | null
          created_at?: string
          id?: string
          position?: number
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cover_url?: string | null
          created_at?: string
          id?: string
          position?: number
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "showcases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shows: {
        Row: {
          audience: string
          caption: string | null
          collab_id: string | null
          created_at: string
          expires_at: string
          hype_count: number
          id: string
          is_showcase: boolean | null
          layers: Json
          lifetime_hours: number
          linked_post_id: string | null
          media_url: string
          mentions: string[]
          poster_url: string | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          track: Json | null
          trim_end: number | null
          trim_start: number | null
          user_id: string
        }
        Insert: {
          audience?: string
          caption?: string | null
          collab_id?: string | null
          created_at?: string
          expires_at?: string
          hype_count?: number
          id?: string
          is_showcase?: boolean | null
          layers?: Json
          lifetime_hours?: number
          linked_post_id?: string | null
          media_url: string
          mentions?: string[]
          poster_url?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          track?: Json | null
          trim_end?: number | null
          trim_start?: number | null
          user_id: string
        }
        Update: {
          audience?: string
          caption?: string | null
          collab_id?: string | null
          created_at?: string
          expires_at?: string
          hype_count?: number
          id?: string
          is_showcase?: boolean | null
          layers?: Json
          lifetime_hours?: number
          linked_post_id?: string | null
          media_url?: string
          mentions?: string[]
          poster_url?: string | null
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          track?: Json | null
          trim_end?: number | null
          trim_start?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shows_collab_id_fkey"
            columns: ["collab_id"]
            isOneToOne: false
            referencedRelation: "show_collabs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shows_linked_post_id_fkey"
            columns: ["linked_post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shows_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      spotify_accounts: {
        Row: {
          access_token: string
          connected_at: string
          display_name: string | null
          expires_at: string
          product: string | null
          refresh_token: string
          scope: string | null
          spotify_user_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          access_token: string
          connected_at?: string
          display_name?: string | null
          expires_at: string
          product?: string | null
          refresh_token: string
          scope?: string | null
          spotify_user_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token?: string
          connected_at?: string
          display_name?: string | null
          expires_at?: string
          product?: string | null
          refresh_token?: string
          scope?: string | null
          spotify_user_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      stickers: {
        Row: {
          created_at: string
          deleted_at: string | null
          edge: string
          height: number
          id: string
          owner_id: string | null
          path: string
          width: number
        }
        Insert: {
          created_at?: string
          deleted_at?: string | null
          edge?: string
          height: number
          id?: string
          owner_id?: string | null
          path: string
          width: number
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          edge?: string
          height?: number
          id?: string
          owner_id?: string | null
          path?: string
          width?: number
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string | null
          id: string
          plan: string
          provider: string
          provider_ref: string | null
          reminded_at: string | null
          status: string
          trial_ends_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan: string
          provider: string
          provider_ref?: string | null
          reminded_at?: string | null
          status?: string
          trial_ends_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan?: string
          provider?: string
          provider_ref?: string | null
          reminded_at?: string | null
          status?: string
          trial_ends_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_keys: {
        Row: {
          created_at: string
          identity_pub: string
          mk_wrapped_pw: string | null
          mk_wrapped_rc: string
          rc_confirmed_at: string | null
          salt_pw: string | null
          salt_rc: string
          seed_wrapped: string
          signing_pub: string
          updated_at: string
          user_id: string
          version: number
        }
        Insert: {
          created_at?: string
          identity_pub: string
          mk_wrapped_pw?: string | null
          mk_wrapped_rc: string
          rc_confirmed_at?: string | null
          salt_pw?: string | null
          salt_rc: string
          seed_wrapped: string
          signing_pub: string
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          created_at?: string
          identity_pub?: string
          mk_wrapped_pw?: string | null
          mk_wrapped_rc?: string
          rc_confirmed_at?: string | null
          salt_pw?: string | null
          salt_rc?: string
          seed_wrapped?: string
          signing_pub?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      vault_unlocks: {
        Row: {
          expires_at: string
          user_id: string
        }
        Insert: {
          expires_at: string
          user_id: string
        }
        Update: {
          expires_at?: string
          user_id?: string
        }
        Relationships: []
      }
      waitlist: {
        Row: {
          created_at: string
          email: string
          id: string
          source: string | null
          user_agent: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          source?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          source?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_call: { Args: { p_call_id: string }; Returns: undefined }
      add_conversation_member: {
        Args: { p_conversation_id: string; p_user_id: string }
        Returns: undefined
      }
      admin_acknowledge_report: {
        Args: { p_id: string; p_table: string }
        Returns: undefined
      }
      admin_ghost_shares: {
        Args: { p_recipient: string }
        Returns: {
          cancel_reason: string
          cancelled_at: string
          content_id: string
          created_at: string
          delivered_at: string
          id: string
          kind: string
          sender_id: string
          sender_username: string
        }[]
      }
      admin_place_frame: {
        Args: {
          p_id: string
          p_offset_x: number
          p_offset_y: number
          p_rotation: number
          p_scale: number
        }
        Returns: undefined
      }
      admin_remove_content: {
        Args: {
          p_reason?: string
          p_report_id?: string
          p_target_id: string
          p_target_type: string
        }
        Returns: undefined
      }
      admin_resolve_report: {
        Args: { p_id: string; p_status: string; p_table: string }
        Returns: undefined
      }
      admin_restore_content: {
        Args: { p_target_id: string; p_target_type: string }
        Returns: undefined
      }
      admin_save_frame:
        | {
            Args: {
              p_asset_path: string
              p_id: string
              p_name: string
              p_offset_x?: number
              p_offset_y?: number
              p_scale?: number
              p_tier: string
            }
            Returns: undefined
          }
        | {
            Args: {
              p_asset_path: string
              p_id: string
              p_name: string
              p_offset_x?: number
              p_offset_y?: number
              p_rotation?: number
              p_scale?: number
              p_tier: string
            }
            Returns: undefined
          }
      admin_suspend_user: {
        Args: { p_days?: number; p_reason?: string; p_user_id: string }
        Returns: undefined
      }
      admin_unsuspend_user: { Args: { p_user_id: string }; Returns: undefined }
      admin_update_product: {
        Args: {
          p_active?: boolean
          p_id: string
          p_name?: string
          p_sort?: number
          p_tier?: string
        }
        Returns: undefined
      }
      age_ok: { Args: never; Returns: boolean }
      answer_dm_question: {
        Args: { p_body: string; p_message_id: string }
        Returns: Json
      }
      answer_dm_quiz: {
        Args: { p_choice: number; p_message_id: string }
        Returns: Json
      }
      answer_show_question: {
        Args: { p_body: string; p_layer_id: string; p_show_id: string }
        Returns: undefined
      }
      api_rate_limit: { Args: { p_action: string }; Returns: undefined }
      approve_follow_request: {
        Args: { p_requester: string }
        Returns: undefined
      }
      approve_message_request: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      block_message_request: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      block_user: { Args: { p_blocked: string }; Returns: undefined }
      blocked_either_way: { Args: never; Returns: string[] }
      can_read_chat_media: { Args: { p_path: string }; Returns: boolean }
      can_see_activity_of: { Args: { p_user: string }; Returns: boolean }
      can_see_profile: { Args: { p_user: string }; Returns: boolean }
      can_see_show: { Args: { p_show: string }; Returns: boolean }
      capture_creator_daily_stats: { Args: never; Returns: undefined }
      cast_poll_vote: {
        Args: { p_choice: number; p_message_id: string }
        Returns: Json
      }
      cast_show_vote: {
        Args: { p_choice: number; p_layer_id: string; p_show_id: string }
        Returns: Json
      }
      chat_pin_places: { Args: never; Returns: number }
      check_media: { Args: { p_hash: string }; Returns: boolean }
      claim_ghost_share: { Args: { p_kind: string }; Returns: string }
      claim_media: {
        Args: {
          p_hash: string
          p_target_id: string
          p_target_type: string
          p_url: string
        }
        Returns: boolean
      }
      claim_oneshot: { Args: { p_message_id: string }; Returns: string }
      claim_referral: { Args: { p_ref_username: string }; Returns: boolean }
      clear_group_invite: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      clear_lock_pin: {
        Args: { p_current_pin: string; p_scope: string }
        Returns: undefined
      }
      clear_mfa_recovery_codes: { Args: never; Returns: undefined }
      clear_note: { Args: never; Returns: undefined }
      clear_note_reaction: { Args: { p_owner: string }; Returns: undefined }
      collection_role: { Args: { p_collection: string }; Returns: string }
      confirm_recovery: { Args: never; Returns: undefined }
      create_comment: {
        Args: {
          p_body: string
          p_image_url?: string
          p_owner_id?: string
          p_parent_id?: string
          p_post_id: string
        }
        Returns: string
      }
      create_group: {
        Args: { p_member_ids: string[]; p_title: string }
        Returns: string
      }
      create_shot_comment: {
        Args: {
          p_body: string
          p_image_url?: string
          p_owner_id?: string
          p_parent_id?: string
          p_shot_id: string
        }
        Returns: string
      }
      create_show_collab: { Args: { p_title: string }; Returns: string }
      creator_item_stats: {
        Args: { p_limit?: number }
        Returns: {
          avg_completion: number
          caption: string
          comments: number
          cover: string
          created_at: string
          hypes: number
          id: string
          kind: string
          reach: number
          saves: number
          views: number
        }[]
      }
      creator_totals: { Args: never; Returns: Json }
      decide_join_request: {
        Args: {
          p_accept: boolean
          p_conversation_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      decline_call: { Args: { p_call_id: string }; Returns: undefined }
      delete_comment: { Args: { p_id: string }; Returns: boolean }
      deliver_countdown_reminders: { Args: never; Returns: number }
      deliver_due_messages: { Args: never; Returns: number }
      deny_follow_request: { Args: { p_requester: string }; Returns: undefined }
      disconnect_spotify: { Args: never; Returns: undefined }
      dm_sticker_results: {
        Args: { p_message_id: string }
        Returns: {
          answered_at: string
          avatar_hue: number
          avatar_url: string
          body: string
          choices: number[]
          display_name: string
          user_id: string
          username: string
          value: number
        }[]
      }
      drop_password_wrapper: { Args: never; Returns: undefined }
      edit_album_caption: {
        Args: { p_caption: string; p_message_id: string }
        Returns: string
      }
      edit_comment: {
        Args: { p_body: string; p_id: string }
        Returns: undefined
      }
      edit_message: {
        Args: { p_body: string; p_message_id: string }
        Returns: undefined
      }
      end_call: { Args: { p_call_id: string }; Returns: undefined }
      end_my_session: { Args: { p_session_id: string }; Returns: boolean }
      end_other_sessions: { Args: never; Returns: undefined }
      expire_lapsed_subscriptions: { Args: never; Returns: undefined }
      feed_exclusions: {
        Args: never
        Returns: {
          muted: string[]
          posts: string[]
          shots: string[]
        }[]
      }
      file_items: {
        Args: {
          p_folder: string
          p_from?: string
          p_posts?: string[]
          p_shots?: string[]
        }
        Returns: undefined
      }
      follow_user: { Args: { p_target: string }; Returns: string }
      followed_shot_rehypes: {
        Args: { p_limit?: number }
        Returns: {
          rehyped_at: string
          rehyper_id: string
          rehyper_name: string
          shot: Json
        }[]
      }
      forget_diary: { Args: { p_written_at: string }; Returns: undefined }
      forget_one_view: {
        Args: { p_id: string; p_kind: string }
        Returns: undefined
      }
      forget_views: { Args: { p_kind?: string }; Returns: number }
      generate_mfa_recovery_codes: { Args: never; Returns: string[] }
      get_affinity: { Args: { p_lookback_days?: number }; Returns: Json }
      get_creator_timeseries: {
        Args: { p_days?: number }
        Returns: {
          comments: number
          day: string
          follows: number
          hypes: number
          saves: number
        }[]
      }
      get_diary_archive: {
        Args: { p_limit?: number }
        Returns: {
          audience: string
          color: string
          ended_how: string
          id: string
          image_url: string
          text: string
          track: Json
          written_at: string
        }[]
      }
      get_folders: {
        Args: never
        Returns: {
          color: string
          cover_url: string
          covers: Json
          created_at: string
          emoji: string
          id: string
          is_owner: boolean
          item_count: number
          member_count: number
          name: string
          owner_id: string
          owner_username: string
          position: number
        }[]
      }
      get_inbox_summary: {
        Args: { p_conversation_ids: string[] }
        Returns: {
          conversation_id: string
          last_body: string
          last_created_at: string
          last_kind: string
          last_sender_id: string
          unread_count: number
        }[]
      }
      get_notes: {
        Args: never
        Returns: {
          audience: string
          avatar_hue: number
          avatar_url: string
          color: string
          created_at: string
          display_name: string
          image_url: string
          is_self: boolean
          text: string
          track: Json
          user_id: string
          username: string
        }[]
      }
      get_notes_for: {
        Args: { p_user_ids: string[] }
        Returns: {
          audience: string
          avatar_hue: number
          avatar_url: string
          created_at: string
          display_name: string
          text: string
          track: Json
          user_id: string
          username: string
        }[]
      }
      get_or_create_dm: { Args: { p_other: string }; Returns: string }
      get_poll_counts: {
        Args: { p_post_id: string }
        Returns: {
          option_idx: number
          votes: number
        }[]
      }
      get_suggested_people: {
        Args: { p_limit?: number }
        Returns: {
          avatar_hue: number
          avatar_url: string
          bio: string
          display_name: string
          id: string
          is_verified: boolean
          profile_tags: string[]
          score: number
          username: string
        }[]
      }
      get_topic_cards: {
        Args: { p_limit?: number }
        Returns: {
          cover_url: string
          last_at: string
          post_count: number
          recent_count: number
          tag: string
        }[]
      }
      get_trending_tags: {
        Args: { p_limit?: number }
        Returns: {
          recent: number
          score: number
          tag: string
        }[]
      }
      get_user_streak: {
        Args: { p_user_id: string }
        Returns: {
          current_streak: number
          hypes_received: number
          longest_streak: number
          total_posts: number
        }[]
      }
      ghost_are_mutuals: {
        Args: { p_a: string; p_b: string }
        Returns: boolean
      }
      ghost_can_view: {
        Args: { p_author: string; p_viewer: string }
        Returns: boolean
      }
      ghost_content_author: {
        Args: { p_content_id: string; p_kind: string }
        Returns: string
      }
      ghost_hype_reveal: {
        Args: { p_content_id: string; p_kind: string }
        Returns: boolean
      }
      ghost_share_allowance: {
        Args: never
        Returns: {
          allowed: number
          resets_at: string
          used: number
        }[]
      }
      ghost_share_enabled: { Args: never; Returns: boolean }
      ghost_share_status: {
        Args: { p_content_id: string; p_kind: string }
        Returns: {
          allowed: number
          can: boolean
          resets_at: string
          used: number
        }[]
      }
      ghost_share_targets: {
        Args: { p_content_id: string; p_kind: string }
        Returns: {
          already_this_week: boolean
          avatar_hue: number
          avatar_url: string
          id: string
          name: string
          username: string
        }[]
      }
      ghost_week_start: { Args: never; Returns: string }
      has_lock_pin: { Args: { p_scope: string }; Returns: boolean }
      hide_content: {
        Args: { p_content_id: string; p_kind: string }
        Returns: undefined
      }
      hype_proof: {
        Args: { p_target_ids: string[]; p_target_type: string }
        Returns: {
          friend_count: number
          previewers: Json
          target_id: string
        }[]
      }
      hyped_by: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_target_id: string
          p_target_type: string
        }
        Returns: {
          avatar_url: string
          hue: number
          id: string
          is_verified: boolean
          name: string
          relation: string
          username: string
        }[]
      }
      in_show_collab: {
        Args: { p_collab: string; p_user: string }
        Returns: boolean
      }
      increment_post_view: { Args: { p_post_id: string }; Returns: undefined }
      init_user_keys: {
        Args: {
          p_identity_pub: string
          p_mk_wrapped_pw: string
          p_mk_wrapped_rc: string
          p_salt_pw: string
          p_salt_rc: string
          p_seed_wrapped: string
          p_signing_pub: string
        }
        Returns: boolean
      }
      invite_to_playlist: {
        Args: { p_collection: string; p_user: string }
        Returns: undefined
      }
      invite_to_show_collab: {
        Args: { p_collab: string; p_user: string }
        Returns: undefined
      }
      ip_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      is_admin: { Args: never; Returns: boolean }
      is_comment_image: { Args: { p_url: string }; Returns: boolean }
      is_conv_admin: { Args: { p_conversation_id: string }; Returns: boolean }
      is_conv_member: { Args: { conv: string }; Returns: boolean }
      is_hyper_of: { Args: { p_author: string }; Returns: boolean }
      is_media_blocked: { Args: { p_hash: unknown }; Returns: boolean }
      is_suspended: { Args: { p_user?: string }; Returns: boolean }
      join_add_yours: {
        Args: { p_layer_id: string; p_show_id: string }
        Returns: string
      }
      join_by_invite: { Args: { p_code: string }; Returns: Json }
      join_group_call: { Args: { p_call_id: string }; Returns: undefined }
      join_show_collab: { Args: { p_collab: string }; Returns: undefined }
      leave_conversation: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      leave_group_call: { Args: { p_call_id: string }; Returns: undefined }
      leave_show_collab: { Args: { p_collab: string }; Returns: undefined }
      lock_vault: { Args: never; Returns: undefined }
      list_my_sessions: {
        Args: never
        Returns: {
          id: string
          is_current: boolean
          label: string
          last_active: string
          signed_in_at: string
        }[]
      }
      log_security_alert: { Args: { p_body: string }; Returns: undefined }
      mark_call_busy: { Args: { p_call_id: string }; Returns: undefined }
      mark_call_missed: { Args: { p_call_id: string }; Returns: undefined }
      mark_conversation_read: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      mark_notifications_read: { Args: never; Returns: undefined }
      max_pinned_messages: { Args: never; Returns: number }
      max_pinned_posts: { Args: never; Returns: number }
      media_hash_bits: { Args: { p_hash: string }; Returns: unknown }
      media_match_distance: { Args: never; Returns: number }
      mention_allowed: {
        Args: { p_actor: string; p_target: string }
        Returns: boolean
      }
      mfa_recovery_codes_remaining: { Args: never; Returns: number }
      min_app_build: { Args: never; Returns: number }
      mute_user: { Args: { p_target: string }; Returns: undefined }
      my_archive: {
        Args: never
        Returns: {
          archived_at: string
          caption: string
          id: string
          kind: string
          media_url: string
          thumb: string
        }[]
      }
      my_chat_levels: {
        Args: never
        Returns: {
          conversation_id: string
          level: string
        }[]
      }
      my_ghost_shares: {
        Args: never
        Returns: {
          content_id: string
          created_at: string
          id: string
          kind: string
          recipient_avatar: string
          recipient_hue: number
          recipient_name: string
          recipient_username: string
        }[]
      }
      my_playlist_invites: {
        Args: never
        Returns: {
          collection_id: string
          color: string
          emoji: string
          invited_at: string
          item_count: number
          name: string
          owner_avatar: string
          owner_hue: number
          owner_name: string
          owner_username: string
        }[]
      }
      my_private_profile: { Args: never; Returns: Json }
      notif_pref_key: { Args: { p_type: string }; Returns: string }
      ops_readiness: {
        Args: never
        Returns: {
          blocked_media_count: number
          cron_active: number
          cron_expected: number
          cron_missing: string[]
          fingerprints_oldest_unverified_hours: number
          fingerprints_unverified: number
          moderation_secret_set: boolean
        }[]
      }
      owns_product: {
        Args: { p_product: string; p_uid: string }
        Returns: boolean
      }
      playlist_invite_candidates: {
        Args: { p_collection: string }
        Returns: {
          avatar_hue: number
          avatar_url: string
          id: string
          name: string
          username: string
        }[]
      }
      playlist_member_cap: { Args: never; Returns: number }
      playlist_members: {
        Args: { p_collection: string }
        Returns: {
          avatar_hue: number
          avatar_url: string
          id: string
          is_owner: boolean
          name: string
          status: string
          username: string
        }[]
      }
      profile_view_stats: { Args: { p_days?: number }; Returns: Json }
      prune_retention: { Args: never; Returns: undefined }
      public_keys: {
        Args: { p_user_ids: string[] }
        Returns: {
          identity_pub: string
          signing_pub: string
          user_id: string
        }[]
      }
      publish_due_scheduled_posts: { Args: never; Returns: number }
      publish_due_scheduled_shots: { Args: never; Returns: number }
      purge_expired_messages: { Args: never; Returns: undefined }
      quick_reply_call: {
        Args: { p_call_id: string; p_reply: string }
        Returns: undefined
      }
      raise_media_report: {
        Args: { p_target_id: string; p_target_type: string }
        Returns: undefined
      }
      rate_limit: {
        Args: { p_action: string; p_limit: number; p_window: string }
        Returns: undefined
      }
      react_to_note: {
        Args: { p_emoji: string; p_owner: string }
        Returns: undefined
      }
      reap_expired_shows: { Args: never; Returns: undefined }
      reap_oneshots: { Args: never; Returns: undefined }
      recently_authenticated: { Args: { p_seconds?: number }; Returns: boolean }
      record_login_session: {
        Args: { p_label?: string; p_session_id: string }
        Returns: undefined
      }
      record_profile_view: {
        Args: { p_profile_id: string }
        Returns: undefined
      }
      record_share: {
        Args: {
          p_destination: string
          p_target_id: string
          p_target_type: string
        }
        Returns: undefined
      }
      record_shot_watch: {
        Args: {
          p_completion: number
          p_duration_ms: number
          p_replays: number
          p_shot_id: string
          p_watched_ms: number
        }
        Returns: undefined
      }
      rehype_deck: {
        Args: { p_kind: string; p_target: string }
        Returns: {
          avatar_hue: number
          avatar_url: string
          display_name: string
          is_me: boolean
          rank: number
          rehyped_at: string
          user_id: string
          username: string
        }[]
      }
      rehype_route: {
        Args: { p_from: string; p_kind: string; p_target: string }
        Returns: {
          avatar_hue: number
          avatar_url: string
          display_name: string
          hop: number
          user_id: string
          username: string
        }[]
      }
      relationship_strength: {
        Args: { p_lookback_days?: number; p_user_ids: string[] }
        Returns: {
          strength: number
          user_id: string
        }[]
      }
      remind_trials_ending: { Args: never; Returns: undefined }
      remove_conversation_member: {
        Args: { p_conversation_id: string; p_user_id: string }
        Returns: undefined
      }
      remove_follower: { Args: { p_follower: string }; Returns: boolean }
      remove_playlist_member: {
        Args: { p_collection: string; p_user?: string }
        Returns: undefined
      }
      reorder_folders: { Args: { p_ids: string[] }; Returns: undefined }
      report_message: {
        Args: { p_details?: string; p_message_id: string; p_reason: string }
        Returns: undefined
      }
      report_sla: {
        Args: never
        Returns: {
          oldest_open_hours: number
          open_over_15_days: number
          open_total: number
          unacknowledged_over_24h: number
        }[]
      }
      report_spotlight_page: {
        Args: { p_details?: string; p_owner: string; p_reason: string; p_written_at: string }
        Returns: undefined
      }
      respond_playlist_invite: {
        Args: { p_accept: boolean; p_collection: string }
        Returns: undefined
      }
      rewrap_master_key: {
        Args: { p_mk_wrapped_pw: string; p_salt_pw: string }
        Returns: undefined
      }
      rewrap_recovery: {
        Args: { p_mk_wrapped_rc: string; p_salt_rc: string }
        Returns: undefined
      }
      run_media_verification: { Args: never; Returns: undefined }
      safe_timestamptz: { Args: { p: string }; Returns: string }
      schedule_message: {
        Args: {
          p_body: string
          p_conversation_id: string
          p_reply_to_id?: string
          p_scheduled_at: string
        }
        Returns: string
      }
      scheduled_message_limits: {
        Args: never
        Returns: {
          max_ahead: string
          max_pending: number
          min_lead: string
        }[]
      }
      search_messages: {
        Args: { p_conversation_id: string; p_limit?: number; p_q: string }
        Returns: {
          body: string
          created_at: string
          id: string
          sender_id: string
        }[]
      }
      search_people: {
        Args: { p_limit?: number; p_q: string }
        Returns: {
          avatar_hue: number
          avatar_url: string
          bio: string
          display_name: string
          followers: number
          id: string
          is_verified: boolean
          score: number
          username: string
        }[]
      }
      search_posts: {
        Args: { p_limit?: number; p_q: string }
        Returns: {
          archived_at: string | null
          aspect_ratio: number | null
          body: string | null
          caption: string | null
          comment_count: number
          comments_off: boolean
          created_at: string
          hashtags: string[]
          hype_count: number
          id: string
          image_url: string | null
          image_urls: string[]
          media: Json | null
          mentions: string[]
          pinned_at: string | null
          poll: Json | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          repost_count: number
          save_count: number
          share_count: number
          track: Json | null
          updated_at: string
          user_id: string
          view_count: number
        }[]
        SetofOptions: {
          from: "*"
          to: "posts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      search_saved: {
        Args: { p_limit?: number; p_q: string }
        Returns: {
          caption: string
          id: string
          kind: string
          saved_at: string
          thumb: string
          video: string
        }[]
      }
      search_shots: {
        Args: { p_limit?: number; p_q: string }
        Returns: {
          archived_at: string | null
          audience: string
          caption: string | null
          comment_count: number
          comments_off: boolean
          created_at: string
          duration_secs: number | null
          hashtags: string[]
          hype_count: number
          id: string
          in_showcase: boolean
          media_url: string
          mentions: string[]
          poster_url: string | null
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
          repost_count: number
          save_count: number
          share_count: number
          track: Json | null
          trim_end: number | null
          trim_start: number | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "shots"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      search_suggestions: {
        Args: { p_limit?: number; p_q: string }
        Returns: {
          kind: string
          score: number
          term: string
        }[]
      }
      second_factor_ok: { Args: never; Returns: boolean }
      send_ghost_share: {
        Args: { p_content_id: string; p_kind: string; p_recipient: string }
        Returns: undefined
      }
      send_hype_summaries: { Args: never; Returns: undefined }
      send_dm_sticker: {
        Args: {
          p_answer?: number
          p_at?: string
          p_conversation_id: string
          p_kind: string
          p_options?: string[]
          p_reply_to_id?: string
          p_text: string
        }
        Returns: Json
      }
      send_message: {
        Args: {
          p_body?: string
          p_comment_id?: string
          p_conversation_id: string
          p_kind?: string
          p_metadata?: Json
          p_post_id?: string
          p_reply_to_id?: string
          p_shot_id?: string
          p_storage_path?: string
        }
        Returns: Json
      }
      send_page_reply: {
        Args: { p_body: string; p_owner: string }
        Returns: string
      }
      send_letter: {
        Args: {
          p_allow_save?: boolean
          p_body: string
          p_conversation_id: string
          p_envelope: string
          p_font: string
          p_ink?: string | null
          p_items?: Json
          p_paper: string
          p_reply_to_id?: string
          p_stamp?: Json
          p_wax: string
        }
        Returns: Json
      }
      my_letters: {
        Args: { p_before?: string | null; p_box?: string; p_limit?: number }
        Returns: Json
      }
      open_letter: {
        Args: { p_message_id: string }
        Returns: Json
      }
      send_poll: {
        Args: {
          p_conversation_id: string
          p_multi?: boolean
          p_options: string[]
          p_question: string
          p_reply_to_id?: string
        }
        Returns: Json
      }
      my_sticker_packs: { Args: never; Returns: Json }
      sticker_pack_by_code: { Args: { p_code: string }; Returns: Json }
      create_sticker_pack: {
        Args: {
          p_audience: string
          p_cover_sticker_id?: string
          p_name: string
          p_sticker_ids: string[]
        }
        Returns: Json
      }
      rename_sticker_pack: { Args: { p_name: string; p_pack_id: string }; Returns: Json }
      delete_sticker_pack: { Args: { p_pack_id: string }; Returns: undefined }
      add_stickers_to_pack: { Args: { p_pack_id: string; p_sticker_ids: string[] }; Returns: Json }
      remove_sticker_from_pack: { Args: { p_pack_id: string; p_sticker_id: string }; Returns: Json }
      save_sticker_pack: { Args: { p_code: string }; Returns: Json }
      unsave_sticker_pack: { Args: { p_pack_id: string }; Returns: undefined }
      mark_sticker_pack_seen: { Args: { p_pack_id: string }; Returns: undefined }
      send_sticker_pack: {
        Args: { p_conversation_id: string; p_pack_id: string; p_reply_to_id?: string }
        Returns: Json
      }
      can_open_sticker_pack: { Args: { p_pack_id: string }; Returns: boolean }
      admin_sticker_packs: {
        Args: { p_ids: string[] }
        Returns: { id: string; code: string; name: string; owner_id: string; deleted_at: string | null }[]
      }
      admin_remove_spotlight_page: {
        Args: { p_reason?: string; p_report_id: string }
        Returns: undefined
      }
      admin_remove_sticker_pack: {
        Args: { p_pack_id: string; p_reason?: string; p_report_id?: string }
        Returns: undefined
      }
      set_sticker_favourite: {
        Args: { p_on: boolean; p_sticker_id: string }
        Returns: boolean
      }
      keep_giphy_sticker: {
        Args: { p_file: string; p_giphy_id: string; p_height: number; p_width: number }
        Returns: Json
      }
      my_favourite_stickers: {
        Args: never
        Returns: {
          edge: string
          height: number
          id: string
          path: string
          width: number
        }[]
      }
      can_see_sticker: {
        Args: { p_sticker_id: string }
        Returns: boolean
      }
      send_sticker: {
        Args: {
          p_conversation_id: string
          p_forwarded?: boolean
          p_reply_to_id?: string
          p_sticker_id: string
        }
        Returns: Json
      }
      set_activity_mute: {
        Args: { p_on: boolean; p_user: string }
        Returns: Json
      }
      set_activity_pref: {
        Args: { p_key: string; p_value: Json }
        Returns: Json
      }
      set_archived: {
        Args: { p_archived: boolean; p_id: string; p_kind: string }
        Returns: undefined
      }
      set_auto_delete: {
        Args: { p_after: string; p_conversation_id: string }
        Returns: undefined
      }
      set_chat_level: {
        Args: { p_conversation_id: string; p_level: string }
        Returns: undefined
      }
      set_chat_theme: {
        Args: { p_conversation_id: string; p_theme: string }
        Returns: undefined
      }
      set_comment_pinned: {
        Args: { p_id: string; p_pinned: boolean }
        Returns: undefined
      }
      set_comments_off: {
        Args: { p_id: string; p_kind: string; p_off: boolean }
        Returns: undefined
      }
      set_date_of_birth: { Args: { p_dob: string }; Returns: undefined }
      set_group_invite: {
        Args: { p_conversation_id: string; p_requires_approval?: boolean }
        Returns: string
      }
      set_group_invite_approval: {
        Args: { p_conversation_id: string; p_requires_approval: boolean }
        Returns: undefined
      }
      set_item_folders: {
        Args: { p_folders?: string[]; p_post?: string; p_shot?: string }
        Returns: undefined
      }
      set_lock_pin: {
        Args: { p_pin: string; p_scope: string }
        Returns: undefined
      }
      set_member_role: {
        Args: { p_conversation_id: string; p_role: string; p_user_id: string }
        Returns: undefined
      }
      set_message_pinned: {
        Args: { p_id: string; p_pinned: boolean }
        Returns: undefined
      }
      set_nickname: {
        Args: {
          p_conversation_id: string
          p_nickname: string
          p_subject_id: string
        }
        Returns: undefined
      }
      set_note: {
        Args: {
          p_audience?: string
          p_color?: string
          p_image_url?: string
          p_text: string
          p_track?: Json
        }
        Returns: {
          audience: string
          color: string | null
          created_at: string
          expires_at: string
          image_url: string | null
          text: string
          track: Json | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "notes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_note_color: { Args: { p_color: string }; Returns: undefined }
      set_notif_pref: { Args: { p_key: string; p_on: boolean }; Returns: Json }
      set_post_pinned: {
        Args: { p_id: string; p_pinned: boolean }
        Returns: undefined
      }
      set_shared_nickname: {
        Args: {
          p_conversation_id: string
          p_nickname: string
          p_subject_id: string
        }
        Returns: undefined
      }
      set_dm_slider: {
        Args: { p_message_id: string; p_value: number }
        Returns: Json
      }
      set_show_slider: {
        Args: { p_layer_id: string; p_show_id: string; p_value: number }
        Returns: Json
      }
      set_sound_playlists: {
        Args: { p_folders?: string[]; p_track: Json }
        Returns: undefined
      }
      set_verified: {
        Args: { p_user_id: string; p_value: boolean }
        Returns: undefined
      }
      set_verified_hash: {
        Args: { p_hash: string; p_id: string }
        Returns: undefined
      }
      share_breakdown: {
        Args: { p_target_id: string; p_target_type: string }
        Returns: Json
      }
      share_suggestions: {
        Args: { p_limit?: number }
        Returns: {
          avatar_hue: number
          avatar_url: string
          id: string
          kind: string
          members: number
          name: string
          score: number
          username: string
        }[]
      }
      shared_follows: { Args: { p_other: string }; Returns: Json }
      shot_watch_summary: { Args: { p_shot_id: string }; Returns: Json }
      show_collab_cap: { Args: never; Returns: number }
      show_layer: {
        Args: { p_layer: string; p_show: string; p_types: string[] }
        Returns: Json
      }
      show_options_len: { Args: { p_layer: Json }; Returns: number }
      show_poll_tallies: { Args: { p_show_id: string }; Returns: Json }
      show_slider_voters: {
        Args: { p_layer_id: string; p_show_id: string }
        Returns: {
          avatar_hue: number
          avatar_url: string
          display_name: string
          user_id: string
          username: string
          value: number
        }[]
      }
      show_sticker_results: { Args: { p_show_id: string }; Returns: Json }
      show_sticker_state: { Args: { p_show_id: string }; Returns: Json }
      spotify_connection_status: {
        Args: never
        Returns: {
          connected: boolean
          display_name: string
          is_premium: boolean
        }[]
      }
      start_call: {
        Args: {
          p_conversation_id: string
          p_receiver_id: string
          p_type: string
        }
        Returns: string
      }
      start_group_call: { Args: { p_conversation_id: string }; Returns: string }
      storage_paths_of: {
        Args: { p_user: string }
        Returns: {
          bucket_id: string
          name: string
        }[]
      }
      sync_entitlements: { Args: { p_uid: string }; Returns: undefined }
      toggle_countdown_reminder: {
        Args: { p_layer_id: string; p_show_id: string }
        Returns: boolean
      }
      toggle_hashtag_follow: { Args: { p_tag: string }; Returns: boolean }
      toggle_hype: {
        Args: {
          p_owner_id?: string
          p_target_id: string
          p_target_type: string
        }
        Returns: Json
      }
      toggle_note_hype: { Args: { p_owner: string }; Returns: boolean }
      toggle_reaction: {
        Args: { p_emoji: string; p_message_id: string }
        Returns: undefined
      }
      toggle_screenshot_alert: {
        Args: { p_conversation_id: string }
        Returns: boolean
      }
      toggle_vanish_mode: {
        Args: { p_conversation_id: string }
        Returns: boolean
      }
      top_share_targets: {
        Args: { p_limit?: number }
        Returns: {
          avatar_hue: number
          avatar_url: string
          display_name: string
          id: string
          sends: number
          username: string
        }[]
      }
      touch_last_seen: { Args: never; Returns: string }
      touch_vault: { Args: never; Returns: boolean }
      trending_sounds: {
        Args: { p_limit?: number }
        Returns: {
          track: Json
          uses: number
        }[]
      }
      trial_eligible: { Args: { p_uid: string }; Returns: boolean }
      unfollow_user: { Args: { p_target: string }; Returns: undefined }
      unlock_vault: { Args: { p_pin: string }; Returns: boolean }
      unread_dm_count: { Args: never; Returns: number }
      unsend_message: { Args: { p_message_id: string }; Returns: undefined }
      update_conversation: {
        Args: {
          p_avatar_url?: string
          p_conversation_id: string
          p_title?: string
        }
        Returns: undefined
      }
      vault_overview: {
        Args: never
        Returns: {
          has_pin: boolean
          hidden: number
          locked: number
          unread: boolean
        }[]
      }
      vault_unlocked: { Args: never; Returns: boolean }
      verify_lock_pin: {
        Args: { p_pin: string; p_scope: string }
        Returns: boolean
      }
      verify_mfa_recovery_code: { Args: { p_code: string }; Returns: boolean }
      worn_without_purchase: {
        Args: { p_product: string; p_uid: string }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
