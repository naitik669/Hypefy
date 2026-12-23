-- A username may not be only digits.
--
-- Signing in by phone number is planned, and "9876543210" as a username
-- could be mistaken for somebody else's number. The website and the phone
-- app refuse these already (@hypefy/core/username); this is what refuses
-- them for a caller that goes straight to the API.
--
-- 0 of 37 accounts had one on 23 Dec 2026, so nothing existing is refused.
-- Undo: alter table public.profiles drop constraint profiles_username_not_only_digits;
alter table public.profiles
  add constraint profiles_username_not_only_digits
  check (username is null or username !~ '^[0-9]+$');
