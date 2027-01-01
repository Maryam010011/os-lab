import React, { createContext, useContext } from "react";

/**
 * FolioContext exposes:
 * - SERVER STATE: collection, folio, events
 * - DERIVED HISTORICAL STATE: pinnedVersion (null for live, integer for ?v=N)
 * - ACTION DISPATCHER: send(command), refresh()
 */
export const FolioContext = createContext(null);

export function useFolioContext() {
  return useContext(FolioContext);
}
