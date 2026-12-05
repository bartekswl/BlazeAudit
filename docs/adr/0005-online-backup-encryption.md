# ADR 0005 · Online backup encryption and device identity

Online backup is an explicit action from the Database tab. A locally unlocked
account uses its existing email and password. The app proves it holds the
matching Key X by authenticating a one-time server challenge with a dedicated
HMAC key derived from Key X. The challenge is valid for two minutes and bound
to the email, installation UUID, and proposed device credential. The API only
returns the key ID and fingerprint. The installation uses a random device
credential stored with Windows DPAPI. The API stores its digest, assigns a
stable account UUID, and enforces the account's device allowance.

An already provisioned Key X is required on each device. The backup API does
not distribute keys. Use the bundled tester account only for synthetic data.

Electron builds the database snapshot with email recovery disabled. It
encrypts the snapshot with AES-256-GCM using a dedicated HKDF-SHA-256 key
derived from Key X. The encryption authenticates the account ID, key ID,
backup ID, format version, and snapshot date. The API authorizes the transfer
and verifies the encrypted object's byte length and SHA-256.

The desktop verifies the downloaded object before offering a restore and
rechecks the active account after confirmation. Local and online restores use
the same staged restore and keep a pre-restore `.blazebak` encrypted with the
local Key X. The Database tab can import that copy from `restore-recovery`.
Restore history, the recovery folder, and device credentials stay outside
backup snapshots. The local export format and import workflow remain available.
