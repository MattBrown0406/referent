import { useRef } from 'react';
import { ScrollView, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';

// Where a scroll view was, kept outside it (a ref in the model), so the view
// can be taken away and put back at the same place.
export type ScrollMemory = { key: string; y: number };

type Props = ScrollViewProps & {
  /** Holds the position. Only a position saved under `memoryKey` is restored. */
  memory: { current: ScrollMemory };
  memoryKey: string;
};

// A ScrollView that comes back where it was left.
//
// The case file swaps its contents for a form (the insurance plan, a benefits
// check, a contact...) inside the one native sheet, and each of those has its
// own scroll view (a `key` each), so a form no longer opens scrolled to
// wherever the case file was. That takes the case file's scroll view away
// while a form is up; this one remembers its place and returns to it, so
// closing a form puts the practitioner back at the card they came from.
export function RememberedScrollView({ memory, memoryKey, onScroll, onContentSizeChange, children, ...rest }: Props) {
  const view = useRef<ScrollView>(null);
  // Where it was, read once when this view mounts.
  const startY = useRef(memory.current.key === memoryKey ? memory.current.y : 0).current;
  const restored = useRef(startY <= 0);
  return (
    <ScrollView
      ref={view}
      scrollEventThrottle={64}
      {...rest}
      onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
        // Not before the place is restored: the first events of a new view report the top.
        if (restored.current) memory.current = { key: memoryKey, y: event.nativeEvent.contentOffset.y };
        onScroll?.(event);
      }}
      onContentSizeChange={(width, height) => {
        // Once there is content to scroll: back to where it was, without animating.
        if (!restored.current && height > 0) {
          restored.current = true;
          view.current?.scrollTo({ y: startY, animated: false });
        }
        onContentSizeChange?.(width, height);
      }}
    >
      {children}
    </ScrollView>
  );
}
