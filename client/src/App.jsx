import { Link, Route, Routes } from 'react-router-dom';
import CommentsPanel from './components/CommentsPanel.jsx';

function Home() {
  return <main className="shell">
    <nav className="nav"><Link className="brand" to="/">◈ DevFlow</Link><span className="nav-note">Team workspace</span></nav>
    <section className="hero">
      <p className="eyebrow">COLLABORATE · PLAN · DELIVER</p>
      <h1>Make teamwork<br /><span>flow naturally.</span></h1>
      <p className="intro">A shared workspace for projects, tasks and teams. Built collaboratively by our student engineering team.</p>
      <div className="actions"><a className="primary" href="https://github.com/rajan9test/DevFlow-Collaborative-Project-Management-Platform/issues">Explore student issues</a><a className="secondary" href="/api-docs">API documentation</a></div>
    </section>
    <section className="cards"><article><b>01 / PLAN</b><h2>Organize projects</h2><p>Bring work, people and priorities into one place.</p></article><article><b>02 / TRACK</b><h2>Move work forward</h2><p>Break projects into actionable tasks and milestones.</p></article><article><b>03 / LEARN</b><h2>Build together</h2><p>Practice real GitHub collaboration through student-owned issues.</p></article></section>
    <CommentsPanel />
    <footer>DevFlow · Collaborative Project Management Platform</footer>
  </main>;
}

export default function App() {
  return <Routes><Route path="/" element={<Home />} /><Route path="*" element={<Home />} /></Routes>;
}