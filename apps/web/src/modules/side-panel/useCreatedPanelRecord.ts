import { useContext, useEffect, useRef } from 'react';
import { SidePanelRecordPathContext } from './recordView';
import { NEW_RECORD_ID } from './sidePanelPaths';
import { forgetUnsaved } from './unsavedForms';
import { useSidePanel, useSidePanelDraftOf } from './useSidePanel';

// A save can finish while a related record is open. Replace its draft in the
// history without moving the user; a closed editor must not reopen itself.
// A draft opened to pick its record (`openNew(type, defaults, onCreated)`) hands
// the id back and leaves instead: back to the record it came from, else closed.
export const useCreatedPanelRecord = (contentType: string): ((id: string) => void) => {
  const { replaceRecord, back, canGoBack, close } = useSidePanel();
  const onCreated = useSidePanelDraftOf(contentType)?.onCreated;
  const path = useContext(SidePanelRecordPathContext);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  return (id: string) => {
    if (!mounted.current) return;

    if (onCreated) {
      onCreated(id);
      forgetUnsaved([path]);

      if (canGoBack) back();
      else close();

      return;
    }

    replaceRecord({ contentType, contentId: NEW_RECORD_ID }, { contentType, contentId: id });
  };
};
