import { Component } from 'react';

/** Last line of defence: a render crash shows a message instead of a blank page. */
export default class ErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.error('UI crashed:', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="container" style={{ textAlign: 'center', paddingTop: 80 }}>
        <h2>Something went wrong</h2>
        <p className="muted">Reload the page to try again. Nothing you entered was lost on the server.</p>
        <button className="btn" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }
}
