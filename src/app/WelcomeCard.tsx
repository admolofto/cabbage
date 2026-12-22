import { BoardIcon, CabinetIcon, FileIcon } from './icons';

interface WelcomeCardProps {
  onPlaceCabinet: () => void;
  onDrawBoard: () => void;
  onOpen: () => void;
  onAddSample: () => void;
}

/** What an empty model shows: the ways to start, and how to look around. */
export function WelcomeCard({ onPlaceCabinet, onDrawBoard, onOpen, onAddSample }: WelcomeCardProps) {
  return (
    <section className="welcome-card" aria-label="Start a project">
      <h2>What are you building?</h2>
      <div className="welcome-choices">
        <button type="button" onClick={onPlaceCabinet}>
          <CabinetIcon />
          <span>Place a cabinet</span>
          <kbd>C</kbd>
        </button>
        <button type="button" onClick={onDrawBoard}>
          <BoardIcon />
          <span>Draw a board</span>
          <kbd>B</kbd>
        </button>
        <button type="button" onClick={onOpen}>
          <FileIcon />
          <span>Open a project</span>
          <kbd>Ctrl O</kbd>
        </button>
      </div>
      <p>
        <span className="with-mouse">
          Drag with the middle button to orbit and the right button to pan. Scroll to zoom.
        </span>
        <span className="with-touch">Drag with two fingers to pan and pinch to zoom.</span> Want something to look at
        first?{' '}
        <button type="button" className="text-button" onClick={onAddSample}>
          Add a base cabinet
        </button>
      </p>
    </section>
  );
}
