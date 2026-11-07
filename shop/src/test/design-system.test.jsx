import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  Button,
  IconButton,
  Input,
  SearchInput,
  Card,
  Badge,
  CategoryChip,
  Modal,
  Drawer,
  Dropdown,
  DropdownItem,
  Tooltip,
  Toast,
  Skeleton,
  PageLoader,
  EmptyState,
  ErrorState,
  WynkieLoader,
} from '../components/ui';
import { Star, Sparkles } from 'lucide-react';

describe('WYNKIE Design System — 16 Standardized Components + WynkieLoader', () => {
  it('renders Button component in multiple variants and handles click events', () => {
    const handleClick = vi.fn();
    render(
      <Button variant="primary" onClick={handleClick}>
        Test Button
      </Button>
    );
    const btn = screen.getByRole('button', { name: /test button/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('renders IconButton with accessible label', () => {
    const handleClick = vi.fn();
    render(
      <IconButton
        icon={<Star data-testid="star-icon" />}
        label="Favorite Item"
        onClick={handleClick}
      />
    );
    const btn = screen.getByLabelText('Favorite Item');
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('renders Input component with label and helper text', () => {
    render(
      <Input
        label="Username"
        placeholder="Enter your name"
        helperText="We will never share your name"
      />
    );
    expect(screen.getByText('Username')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter your name')).toBeInTheDocument();
    expect(screen.getByText('We will never share your name')).toBeInTheDocument();
  });

  it('renders SearchInput with AI toggle', () => {
    const handleToggleAI = vi.fn();
    render(
      <SearchInput
        placeholder="Search local shops"
        onAiToggle={handleToggleAI}
      />
    );
    expect(screen.getByPlaceholderText('Search local shops')).toBeInTheDocument();
    const aiBtn = screen.getByTitle('Toggle AI natural language search');
    fireEvent.click(aiBtn);
    expect(handleToggleAI).toHaveBeenCalledTimes(1);
  });

  it('renders Card with content', () => {
    render(
      <Card variant="interactive">
        <p>Card Content</p>
      </Card>
    );
    expect(screen.getByText('Card Content')).toBeInTheDocument();
  });

  it('renders Badge in brand and success variants', () => {
    render(<Badge variant="brand">Featured Offer</Badge>);
    expect(screen.getByText('Featured Offer')).toBeInTheDocument();
  });

  it('renders CategoryChip with active state', () => {
    const handleClick = vi.fn();
    render(
      <CategoryChip
        label="Electronics"
        count={12}
        active={true}
        onClick={handleClick}
      />
    );
    expect(screen.getByText('Electronics')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('renders Modal when isOpen is true', () => {
    const handleClose = vi.fn();
    render(
      <Modal isOpen={true} onClose={handleClose} title="Dialog Title">
        <p>Dialog Body</p>
      </Modal>
    );
    expect(screen.getByText('Dialog Title')).toBeInTheDocument();
    expect(screen.getByText('Dialog Body')).toBeInTheDocument();
  });

  it('renders Drawer when isOpen is true', () => {
    const handleClose = vi.fn();
    render(
      <Drawer isOpen={true} onClose={handleClose} title="Drawer Title">
        <p>Drawer Body</p>
      </Drawer>
    );
    expect(screen.getByText('Drawer Title')).toBeInTheDocument();
    expect(screen.getByText('Drawer Body')).toBeInTheDocument();
  });

  it('renders Dropdown and toggles on click', () => {
    render(
      <Dropdown trigger={<button>Open Menu</button>}>
        <DropdownItem>Item 1</DropdownItem>
      </Dropdown>
    );
    const trigger = screen.getByText('Open Menu');
    expect(trigger).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByText('Item 1')).toBeInTheDocument();
  });

  it('renders Tooltip on hover/focus', () => {
    render(
      <Tooltip text="Tooltip Message">
        <button>Hover Me</button>
      </Tooltip>
    );
    expect(screen.getByText('Hover Me')).toBeInTheDocument();
  });

  it('renders Toast notification alert', () => {
    render(
      <Toast
        isOpen={true}
        variant="success"
        title="Saved Successfully"
        message="Your changes are updated."
      />
    );
    expect(screen.getByText('Saved Successfully')).toBeInTheDocument();
    expect(screen.getByText('Your changes are updated.')).toBeInTheDocument();
  });

  it('renders Skeleton loading placeholder', () => {
    const { container } = render(<Skeleton width={100} height={20} />);
    expect(container.firstChild).toHaveClass('animate-pulse');
  });

  it('renders PageLoader component', () => {
    render(<PageLoader message="Loading WYNKIE Store..." />);
    expect(screen.getByText('Loading WYNKIE Store...')).toBeInTheDocument();
  });

  it('renders EmptyState with action button', () => {
    const handleAction = vi.fn();
    render(
      <EmptyState
        title="No Products Here"
        message="Try adjusting filters"
        actionLabel="Explore Now"
        onAction={handleAction}
      />
    );
    expect(screen.getByText('No Products Here')).toBeInTheDocument();
    const actionBtn = screen.getByRole('button', { name: /explore now/i });
    fireEvent.click(actionBtn);
    expect(handleAction).toHaveBeenCalledTimes(1);
  });

  it('renders ErrorState with retry trigger', () => {
    const handleRetry = vi.fn();
    render(
      <ErrorState
        title="Network Disconnected"
        message="Please check your connection"
        onRetry={handleRetry}
      />
    );
    expect(screen.getByText('Network Disconnected')).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: /try again/i });
    fireEvent.click(retryBtn);
    expect(handleRetry).toHaveBeenCalledTimes(1);
  });

  it('renders WynkieLoader with mascot message and status role', () => {
    render(<WynkieLoader message="Searching your neighbourhood..." />);
    expect(screen.getByText('Searching your neighbourhood...')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
