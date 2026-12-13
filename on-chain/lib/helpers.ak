use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{Assets, add, from_lovelace, zero}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum}
use protocol_settings.{LaunchParams, ProtocolSettings}

// Mocks shared by the on-chain tests.

pub const test_policy_id =
  #"00000000000000000000000000000000000000000000000000000000"

pub const test_settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

pub const test_settings_token_name = "settings"

pub const test_vesting_hash =
  #"22222222222222222222222222222222222222222222222222222222"

pub const test_redeem_hash =
  #"77777777777777777777777777777777777777777777777777777777"

pub const test_fee_key =
  #"33333333333333333333333333333333333333333333333333333333"

pub const test_team_key =
  #"44444444444444444444444444444444444444444444444444444444"

pub const test_advisor_key =
  #"55555555555555555555555555555555555555555555555555555555"

pub const test_creator_key =
  #"66666666666666666666666666666666666666666666666666666666"

pub const test_launch_fee = 100_000_000

pub fn mock_output_reference(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: index,
  }
}

pub fn key_address(key: ByteArray) -> Address {
  Address { payment_credential: VerificationKey(key), stake_credential: None }
}

pub fn script_address(hash: ByteArray) -> Address {
  Address { payment_credential: Script(hash), stake_credential: None }
}

pub fn mock_input(output_reference: OutputReference) -> Input {
  Input {
    output_reference,
    output: Output {
      address: key_address(test_creator_key),
      value: from_lovelace(1_000_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

pub fn pay(address: Address, value: Assets) -> Output {
  Output { address, value, datum: NoDatum, reference_script: None }
}

/// The Settings UTxO as a reference input, holding `launch_fee` and `fee_key`.
pub fn mock_settings_input(launch_fee: Int, fee_key: ByteArray) -> Input {
  let current: Data = ProtocolSettings {
    params: LaunchParams { launch_fee, fee_key_hash: fee_key },
  }
  Input {
    output_reference: mock_output_reference(9),
    output: Output {
      address: script_address(test_settings_policy),
      value: from_lovelace(2_000_000)
        |> add(test_settings_policy, test_settings_token_name, 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

/// A transaction carrying the default Settings UTxO as a reference input.
pub fn with_settings(tx: Transaction) -> Transaction {
  Transaction {
    ..tx,
    reference_inputs: [mock_settings_input(test_launch_fee, test_fee_key)],
  }
}

/// An empty value, re-exported for tests.
pub fn nothing() -> Assets {
  zero
}
