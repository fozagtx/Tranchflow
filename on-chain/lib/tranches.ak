use aiken/primitive/bytearray
use cardano/assets.{AssetName}

// Tranche tokens: shared naming and schedule rules.
//
// A tradable allocation is locked as a date lock that opens at 00:00 UTC on
// its unlock day. For every such lock the launch mints the same amount of a
// tranche token under the launch's own policy, named after the token and the
// day, e.g. "STEADY" unlocking on 1 June 2027 gives "STEADY.20270601". One
// tranche token is a claim on one real token from a lock of that day: burn it
// after the day and the redeem script releases one real token.
//
// The launch policy and the redeem script both derive the name from the lock's
// own datum, so they always agree, and two locks of the same token on the same
// day share one fungible tranche token.

/// Milliseconds in a day.
pub const day_ms = 86_400_000

/// Longest asset name the ledger accepts.
pub const max_asset_name_length = 32

/// Is `[start_time, end_time]` the schedule of a tranche lock: a date lock
/// (one millisecond long) that opens exactly at 00:00 UTC?
pub fn is_tranche_schedule(start_time: Int, end_time: Int) -> Bool {
  end_time > 0 && end_time % day_ms == 0 && start_time + 1 == end_time
}

/// The tranche token's asset name for `token_name` unlocking at `end_time`:
/// the token name, a dot and the UTC date as YYYYMMDD.
pub fn tranche_name(token_name: AssetName, end_time: Int) -> AssetName {
  bytearray.concat(token_name, bytearray.push(date_digits(end_time), 46))
}

/// Can a tranche of `token_name` be named within the ledger's limit?
pub fn fits(token_name: AssetName) -> Bool {
  bytearray.length(token_name) + 9 <= max_asset_name_length
}

/// The UTC date of a POSIX millisecond time as eight ASCII digits, YYYYMMDD.
/// Uses the days-to-civil algorithm of Howard Hinnant ("chrono-compatible
/// low-level date algorithms"), for times on or after 1970-01-01.
pub fn date_digits(posix_ms: Int) -> ByteArray {
  let (y, m, d) = civil_from_days(posix_ms / day_ms)
  digits(y, 4)
    |> bytearray.concat(digits(m, 2))
    |> bytearray.concat(digits(d, 2))
}

/// (year, month, day) of `days` since 1970-01-01, for `days >= 0`.
pub fn civil_from_days(days: Int) -> (Int, Int, Int) {
  expect days >= 0
  let z = days + 719_468
  let era = z / 146_097
  let doe = z - era * 146_097
  let yoe = ( doe - doe / 1_460 + doe / 36_524 - doe / 146_096 ) / 365
  let doy = doe - ( 365 * yoe + yoe / 4 - yoe / 100 )
  let mp = ( 5 * doy + 2 ) / 153
  let d = doy - ( 153 * mp + 2 ) / 5 + 1
  let m = if mp < 10 {
    mp + 3
  } else {
    mp - 9
  }
  let y = yoe + era * 400
  let y = if m <= 2 {
    y + 1
  } else {
    y
  }
  (y, m, d)
}

/// `n` as exactly `width` ASCII decimal digits (zero padded; `n` must fit).
fn digits(n: Int, width: Int) -> ByteArray {
  if width == 0 {
    expect n == 0
    ""
  } else {
    bytearray.concat(digits(n / 10, width - 1), bytearray.push("", 48 + n % 10))
  }
}

// --------------------------------- TESTS --------------------------------------

test epoch_is_19700101() {
  date_digits(0) == "19700101"
}

test known_dates() {
  and {
    // 2027-06-01T00:00:00Z
    date_digits(1_811_808_000_000) == "20270601",
    // 2024-02-29T00:00:00Z (leap day)
    date_digits(1_709_164_800_000) == "20240229",
    // 2000-03-01T00:00:00Z (after a 400-year leap day)
    date_digits(951_868_800_000) == "20000301",
    // 2026-12-31T23:59:59.999Z is still the 31st
    date_digits(1_798_761_599_999) == "20261231",
    // 2100-03-01T00:00:00Z (2100 is not a leap year)
    date_digits(4_107_542_400_000) == "21000301",
  }
}

test tranche_name_format() {
  tranche_name("STEADY", 1_811_808_000_000) == "STEADY.20270601"
}

test tranche_schedule_rules() {
  and {
    is_tranche_schedule(1_811_807_999_999, 1_811_808_000_000),
    // not at midnight
    !is_tranche_schedule(1_811_808_000_000, 1_811_808_000_001),
    // longer than a date lock
    !is_tranche_schedule(1_811_721_600_000, 1_811_808_000_000),
    !is_tranche_schedule(-1, 0),
  }
}

test name_length_limit() {
  and {
    fits("ABCDEFGHIJKLMNOPQRSTUVW"),
    !fits("ABCDEFGHIJKLMNOPQRSTUVWX"),
  }
}

test consecutive_days_increase() {
  // Every day across 2027 and leap-year 2028 gets a later YYYYMMDD than the
  // day before it (no repeated or skipped-backwards dates).
  increasing_from(20_819, 731)
}

fn increasing_from(days: Int, remaining: Int) -> Bool {
  if remaining == 0 {
    True
  } else {
    bytearray.compare(
      date_digits(days * day_ms),
      date_digits(( days + 1 ) * day_ms),
    ) == Less && increasing_from(days + 1, remaining - 1)
  }
}
