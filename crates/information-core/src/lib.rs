//! Domain rules shared by graph editors, the canvas and the server.
//! The caller owns storage, authentication, display state and object content.
#![forbid(unsafe_code)]

pub mod actions;
pub mod flow;
pub mod graph;
pub mod objects;
pub mod placement;
pub mod save;
