# API contract

The files in this folder are the **published API contract** of the backend (`recalldb-be`, commit `36f11cc`). The backend
repository is private: its implementation is not part of this public repository, but the contract the
frontend is built against is.

The backend is the source of truth. CI checks these copies against the backend checkout used by the
end-to-end job and fails when they drift.

## Backend access in CI

The end-to-end job checks out `recalldb-be` with a **read-only deploy key** installed on that repository only.
Its private half is stored as the Actions secret `BACKEND_DEPLOY_KEY` in this repository and is used only by
the backend checkout step (`persist-credentials: false`). It cannot write, and it cannot read any other
repository. Pull requests from forks do not receive secrets, so their end-to-end job fails at the first step
with an explanatory error; maintainers run it on branches of this repository.

To rotate: create a new key pair, add the public key to `recalldb-be` as a read-only deploy key, update the secret,
then delete the old deploy key.
