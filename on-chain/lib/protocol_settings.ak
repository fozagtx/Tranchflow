use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}

// This module only *reads* the Settings UTxO. The Settings validator itself is
// not compiled here and is not in blueprint/plutus.json: it ships precompiled in
// the `@contracts-library/meshjs` npm package (the `settings_typed` variant),
// which the off-chain component uses to launch and update it.
//
// The launch policy is bound to one Settings instance through its
// `settings_policy` / `settings_token_name` parameters.

/// What a launch pays: `launch_fee` lovelace to the payment key `fee_key_hash`.
pub type LaunchParams {
  launch_fee: Int,
  fee_key_hash: VerificationKeyHash,
}

/// The protocol-wide settings stored in the Settings UTxO (its datum's
/// `current` field). A single-field record encodes as `Constr(0, [_])`, the
/// shape the library's `settings_typed` validator requires.
pub type ProtocolSettings {
  params: LaunchParams,
}

/// Read the settings from the transaction's reference input that holds the
/// settings NFT. Fails if that reference input is missing or malformed.
/// `settings_policy` and `settings_token_name` must come from validator
/// parameters, never from a datum or redeemer.
pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> ProtocolSettings {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: ProtocolSettings = datum.current
  settings
}
