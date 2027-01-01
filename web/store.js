import { configureStore, createSlice } from "@reduxjs/toolkit";

/**
 * USER DRAFT STATE (Redux):
 * - selectedFragment: currently inspected fragment ID
 * - pinnedKey: pinned reconstruction key for comparison
 * - draftRows: user's manual Dawn/Dusk arrangement draft (preserved on check errors)
 * - whatIfAllowance: temporary client-side allowance preview (never mutates server folio)
 * - status: transport/command status ('idle' | 'pending' | 'accepted' | 'rejected' | 'disconnected' | 'expired')
 */
const draftSlice = createSlice({
  name: "draft",
  initialState: {
    selectedFragment: null,
    pinnedKey: "",
    draftRows: null,
    whatIfAllowance: null,
    status: "idle",
    statusMessage: "",
  },
  reducers: {
    selectFragment: (state, action) => {
      state.selectedFragment = action.payload;
    },
    setPinnedKey: (state, action) => {
      state.pinnedKey = action.payload;
    },
    setDraftRows: (state, action) => {
      state.draftRows = action.payload;
    },
    setWhatIfAllowance: (state, action) => {
      state.whatIfAllowance = action.payload;
    },
    setStatus: (state, action) => {
      state.status = action.payload.status;
      state.statusMessage = action.payload.message || "";
    },
    clearPrivateState: (state) => {
      state.selectedFragment = null;
      state.pinnedKey = "";
      state.draftRows = null;
      state.whatIfAllowance = null;
      state.status = "idle";
      state.statusMessage = "";
    },
  },
});

export const {
  selectFragment,
  setPinnedKey,
  setDraftRows,
  setWhatIfAllowance,
  setStatus,
  clearPrivateState,
} = draftSlice.actions;

export const store = configureStore({
  reducer: {
    draft: draftSlice.reducer,
  },
});
